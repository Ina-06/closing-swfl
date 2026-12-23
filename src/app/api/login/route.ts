import { timingSafeEqual } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { codeAccessOf, ROLES, type Role } from "@/lib/constants";
import { codeMatches, isCode } from "@/lib/keys";

/**
 * The key check happens here, on the server, and nowhere else.
 *
 * The browser never sees APP_ACCESS_KEY. It posts what was typed, and gets
 * back either a Firebase custom token carrying a `role` claim, or an error.
 * The role claim is what firestore.rules reads — a client that fakes its way
 * past this screen still cannot read or write a single document.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Constant-time compare, so response timing never leaks how much of the key matched. */
function keyMatches(input: string, expected: string): boolean {
  const a = Buffer.from(input, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Still burn a comparison so a wrong-length key is not measurably faster.
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Per-IP throttle. Serverless instances come and go, so this is a speed bump
 * rather than a wall — enough to make guessing a shared key impractical
 * without ever locking out the closer mid-wave.
 */
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 10;

function throttled(ip: string): boolean {
  const now = Date.now();
  const record = attempts.get(ip);

  if (!record || now > record.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }

  record.count += 1;
  return record.count > MAX_ATTEMPTS;
}

function fail(message: string, status = 401) {
  return Response.json({ error: message }, { status });
}

/**
 * A durable brake on guessing a six-digit code.
 *
 * The per-IP counter above lives in memory, which on a serverless host means
 * it lives for as long as one instance does — a speed bump, and easy to walk
 * around with a second address. Six digits is only a million possibilities, so
 * for these the count is kept in the database where every instance shares it.
 *
 * Deliberately generous: a stand-in mistyping twice must never be locked out,
 * and someone burning the budget on purpose only costs the station the ability
 * to hand out a code for a quarter of an hour.
 */
const ONETIME_WINDOW_MS = 15 * 60_000;
const ONETIME_MAX_FAILURES = 30;

function failureRef(name: string) {
  return getAdminDb().collection("throttle").doc(name);
}

async function locked(name: string): Promise<boolean> {
  const snapshot = await failureRef(name).get();
  const data = snapshot.data();
  if (!data) return false;

  const started = data.windowStart instanceof Timestamp ? data.windowStart.toMillis() : 0;
  if (Date.now() - started > ONETIME_WINDOW_MS) return false;
  return (typeof data.failures === "number" ? data.failures : 0) >= ONETIME_MAX_FAILURES;
}

async function noteFailure(name: string) {
  const reference = failureRef(name);
  await getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const data = snapshot.data();
    const started =
      data?.windowStart instanceof Timestamp ? data.windowStart.toMillis() : 0;

    if (Date.now() - started > ONETIME_WINDOW_MS) {
      transaction.set(reference, { windowStart: Timestamp.now(), failures: 1 });
      return;
    }

    transaction.set(
      reference,
      { failures: (typeof data?.failures === "number" ? data.failures : 0) + 1 },
      { merge: true },
    );
  });
}

/**
 * Redeem an opener or closer code.
 *
 * We cannot look a code up — nothing here knows what any of them are, only
 * their hashes. So every live code is tried in turn. That sounds wasteful and
 * is actually the point: scrypt is slow, there are never more than a handful
 * live, and an attacker guessing digits pays that cost on every attempt.
 *
 * The token carries the key's id, its expiry and which screens it opens as
 * claims, and firestore.rules checks all three on every read and write. A
 * stand-in's access ending is therefore not something the app remembers to do
 * — it is something the database enforces whether the phone cooperates or not.
 */
async function redeemOneTime(code: string) {
  if (!isCode(code)) {
    return fail("A code is six digits.", 400);
  }

  if (await locked("onetime")) {
    return fail(
      "Too many wrong codes have been tried. Wait fifteen minutes, or sign in with the station key.",
      429,
    );
  }

  const keys = getAdminDb().collection("accessKeys");
  const live = await keys.where("expiresAt", ">", Timestamp.now()).get();

  for (const document of live.docs) {
    const data = document.data();
    if (data.revokedAt) continue;
    if (typeof data.salt !== "string" || typeof data.hash !== "string") continue;
    if (!(await codeMatches(code, data.salt, data.hash))) continue;

    const expiresAt: number = data.expiresAt.toMillis();

    // When it was first used, for the dispatcher's list. The code stays good
    // until it expires or is revoked, so signing out never strands anybody.
    if (!data.usedAt) {
      await document.ref.update({
        usedAt: Timestamp.now(),
        usedBy: `onetime-${document.id}`,
      });
    }

    const token = await getAdminAuth().createCustomToken(
      // Its own uid, so two stand-ins on two nights are never the same session.
      `onetime-${document.id}`,
      {
        role: "onetime",
        keyId: document.id,
        keyExp: expiresAt,
        keyFor: codeAccessOf(data.access),
      },
    );

    return Response.json({ token, role: "onetime", expiresAt });
  }

  await noteFailure("onetime");
  return fail("That code is not right, or it has expired.");
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

  if (throttled(ip)) {
    return fail("Too many attempts. Wait a minute and try again.", 429);
  }

  let body: { key?: unknown; role?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("Malformed request.", 400);
  }

  const key = typeof body.key === "string" ? body.key.trim() : "";
  const role = typeof body.role === "string" ? body.role : "";

  if (!ROLES.includes(role as Role)) {
    return fail("Pick a role.", 400);
  }
  if (!key) {
    return fail("Enter the access key.", 400);
  }

  if (role === "onetime") {
    return redeemOneTime(key);
  }

  /**
   * The MT team has its own code, not the station key. Each role checks
   * against exactly one secret, so the station key cannot open the MT portal
   * and the MT code cannot open anything else.
   */
  const envName =
    role === "mt"
      ? "MT_ACCESS_KEY"
      : role === "settings"
        ? "SETTINGS_ACCESS_KEY"
        : "APP_ACCESS_KEY";
  const expected = process.env[envName];
  if (!expected) {
    console.error(`${envName} is not set — no one can log in as ${role}.`);
    return fail("The server is missing its access key. Tell the dispatcher.", 500);
  }

  /**
   * The settings passkey is its own secret or it is nothing. Set to the station
   * key it would let everybody in, so it is refused outright. It is also likely
   * to be short, so wrong tries are counted across every address, like codes.
   */
  if (role === "settings") {
    if (
      expected === process.env.APP_ACCESS_KEY ||
      expected === process.env.MT_ACCESS_KEY
    ) {
      console.error("SETTINGS_ACCESS_KEY is the same as another key.");
      return fail("The settings passkey must be different from the station key.", 500);
    }
    if (await locked("settings")) {
      return fail("Too many wrong tries. Wait fifteen minutes.", 429);
    }
  }

  if (!keyMatches(key, expected)) {
    if (role === "settings") {
      await noteFailure("settings");
      return fail("That passkey is not right.");
    }
    return fail("That key is not right.");
  }

  try {
    // One stable uid per role. Both devices signing in as the closer share it,
    // which is what we want — the closer is a station position, not a person.
    const token = await getAdminAuth().createCustomToken(`role-${role}`, {
      role,
    });
    return Response.json({ token, role });
  } catch (error) {
    console.error("Failed to mint a custom token:", error);
    return fail("Could not start a session. Check the server credentials.", 500);
  }
}
