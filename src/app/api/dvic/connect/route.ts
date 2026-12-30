import { randomInt } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { requireRole } from "@/lib/server/auth";
import { connections, forgetConnectorIfAlone, isId, pairings, refuse, reply, sha256 } from "@/lib/server/dvic";

/**
 * The dispatcher's DVIC laptops: list them, make a pairing code, disconnect one.
 *
 *   GET                    → { laptops }
 *   POST   { label }       → { code, expiresAt }, shown once
 *   DELETE { id }          → refused from its next call on
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAIRING_MS = 10 * 60_000;
const MAX_LAPTOPS = 10;

export type LaptopRow = {
  id: string;
  label: string;
  createdAt: number;
  lastSeenAt: number | null;
  state: string;
};

const DENIED = "Only the dispatcher can connect a laptop.";
const millis = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : null);

export async function GET(request: Request) {
  if (!(await requireRole(request, ["dispatcher"]))) return refuse(DENIED, 403);
  const snapshot = await connections().where("revokedAt", "==", null).get();
  const laptops: LaptopRow[] = snapshot.docs
    .map((doc) => ({
      id: doc.id,
      label: String(doc.get("label") ?? ""),
      createdAt: millis(doc.get("createdAt")) ?? 0,
      lastSeenAt: millis(doc.get("lastSeenAt")),
      state: String(doc.get("state") ?? ""),
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
  return reply({ laptops, at: Date.now() });
}

export async function POST(request: Request) {
  const caller = await requireRole(request, ["dispatcher"]);
  if (!caller) return refuse(DENIED, 403);
  const body: { label?: unknown } = await request.json().catch(() => ({}));
  const label = typeof body?.label === "string" ? body.label.trim().slice(0, 40) : "";
  if (!label) return refuse("Give the laptop a name first.", 400);

  const live = await connections().where("revokedAt", "==", null).count().get();
  if (live.data().count >= MAX_LAPTOPS) {
    return refuse(`${MAX_LAPTOPS} laptops are connected already. Disconnect one first.`, 409);
  }

  // Codes nobody used are cleared here, the only place that makes them.
  const old = await pairings().where("expiresAt", "<", Timestamp.now()).limit(50).get();
  await Promise.all(old.docs.map((doc) => doc.ref.delete()));

  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  const expiresAt = Date.now() + PAIRING_MS;
  await pairings().doc(sha256(code)).set({
    label,
    createdBy: caller.uid,
    expiresAt: Timestamp.fromMillis(expiresAt),
  });
  return reply({ code, expiresAt });
}

export async function DELETE(request: Request) {
  if (!(await requireRole(request, ["dispatcher"]))) return refuse(DENIED, 403);
  const body: { id?: unknown } = await request.json().catch(() => ({}));
  if (!isId(body?.id)) return refuse("Which laptop?", 400);
  const ref = connections().doc(body.id);
  if (!(await ref.get()).exists) return refuse("That laptop is not connected any more.", 404);
  await ref.update({ revokedAt: Timestamp.now() });
  await forgetConnectorIfAlone();
  return reply({ ok: true });
}
