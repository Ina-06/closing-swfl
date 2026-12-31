import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  PHOTO_VIEWS,
  photosWanted,
  preOf,
  readInspections,
  type DvicInspection,
  type DvicPhotoView,
} from "@/lib/dvic";
import type { Decision, Finding } from "@/lib/dvicDamage";
import { DEFAULT_DVIC_MODEL, dvicModel, type DvicModel } from "@/lib/dvicModels";
import { getAdminBucket, getAdminDb } from "@/lib/firebase/admin";
import { splitCode } from "@/lib/repairs";
import { gemini } from "@/lib/server/dvicAi/gemini";
import { inspect, type Inspected } from "@/lib/server/dvicAi/inspect";
import type { PhotoPair } from "@/lib/server/dvicAi/prompt";
import { AiError, type AiProvider } from "@/lib/server/dvicAi/types";
import { vanNightRef, wantRef } from "@/lib/server/dvic";
import { findVan, vanNumber } from "@/lib/vans";

/**
 * Looking for damage in a trip's photos, once they are all in. A side the
 * pre-trip has too is compared with it; one it does not have is looked at alone.
 *
 * One job per post-trip, held by a lease in a transaction. The upload that
 * completes the photos starts it; if that dies half way, the laptop's next
 * heartbeat picks it up. The result sits on the van's night under `ai`, and
 * `aiNight` on its want is the list of what is still to do.
 */

const PROVIDERS: Record<DvicModel["provider"], AiProvider> = { gemini };

/**
 * A question to Gemini that fails, for any reason, is asked once more at once:
 * see inspect.ts. This is the job, taken up a second time only if the server
 * was cut off or the photos did not open, and then nothing in it is repeated.
 * Nothing else asks again: it costs money.
 */
const TRIES = 2;
/** Longer than every question asked twice. */
const LEASE_MS = 200_000;
const AGAIN_MS = 5_000;
/** Vans in one night, tries counted, whatever happens. About twice a full night's vans. */
export const NIGHT_CALLS = 100;
/** Gemini takes 20 MB in all, and photos grow by a third on the way. */
const MAX_BYTES = 14 * 1024 * 1024;

/** How it is going, for Settings: { night, calls, cost, error, errorAt }. */
const tallyRef = () => getAdminDb().doc("dvicMeta/ai");
const ms = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);

type Trip = { post: DvicInspection; pre: DvicInspection | null; views: DvicPhotoView[]; alone: DvicPhotoView[] };

/** The van's last trip, if its photos are in and the post-trip has any. */
export function tripReady(all: readonly DvicInspection[]): Trip | null {
  const post = all.at(-1);
  if (post?.phase !== "post" || photosWanted(all).length > 0) return null;
  const pre = preOf(all, post);
  const views = PHOTO_VIEWS.filter((view) => post.photos[view]);
  const alone = views.filter((view) => !pre?.photos[view]);
  return views.length > 0 ? { post, pre, views, alone } : null;
}

async function claim(night: string, vanId: string) {
  return getAdminDb().runTransaction(async (transaction) => {
    const [stored, want, settings, tallied] = await Promise.all([
      transaction.get(vanNightRef(night, vanId)),
      transaction.get(wantRef(night, vanId)),
      transaction.get(getAdminDb().doc("settings/dvic")),
      transaction.get(tallyRef()),
    ]);
    const now = Date.now();
    const finished = () => {
      if (want.exists) transaction.update(want.ref, { aiNight: "" });
      return null;
    };
    const trip = tripReady(readInspections(stored.get("inspections")));
    if (!trip || settings.get("enabled") !== true || settings.get("aiEnabled") !== true) return finished();

    const was = stored.get("ai")?.[trip.post.id];
    if (was?.state === "done" || was?.state === "failed") return finished();
    if (was && ms(was.nextAt) > now) return null;

    const tries = Number(was?.tries) || 0;
    const calls = tallied.get("night") === night ? Number(tallied.get("calls")) || 0 : 0;
    const at = Timestamp.fromMillis(now);
    const save = (one: Record<string, unknown>) =>
      transaction.set(stored.ref, { ai: { [trip.post.id]: one } }, { merge: true });
    if (tries >= TRIES || calls >= NIGHT_CALLS) {
      save({ state: "failed", at, error: tries >= TRIES ? (was?.error ?? "busy") : "limit" });
      if (calls >= NIGHT_CALLS) transaction.set(tallyRef(), { error: "limit", errorAt: at }, { merge: true });
      return finished();
    }

    const model = dvicModel(settings.get("model") ?? DEFAULT_DVIC_MODEL) ?? dvicModel(DEFAULT_DVIC_MODEL)!;
    const leaseId = randomBytes(9).toString("base64url");
    const nextAt = Timestamp.fromMillis(now + LEASE_MS);
    save({ state: "running", at, nextAt, leaseId, tries: tries + 1, model: model.id, preId: trip.pre?.id ?? "" });
    if (want.exists) transaction.update(want.ref, { aiNight: night, aiNextAt: nextAt });
    transaction.set(
      tallyRef(),
      calls === 0 ? { night, calls: 1, cost: 0 } : { calls: calls + 1 },
      { merge: true },
    );
    return { ...trip, model, leaseId, tries: tries + 1 };
  });
}

/** What Fleet already knows is wrong with the van, with nobody's name in it. */
async function knownIssues(vanId: string, people: string[]): Promise<string[]> {
  const db = getAdminDb();
  const [vans, repairs] = await Promise.all([
    db.collection("vans").select("key", "issue", "note").get(),
    db.collection("repairs").where("done", "==", false).select("title", "driverName").get(),
  ]);
  const said = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const all = vans.docs.map((doc) => ({
    id: doc.id,
    key: said(doc.get("key")),
    issue: said(doc.get("issue")),
    note: said(doc.get("note")),
  }));
  const byKey = new Map(all.map((one) => [one.key, one]));
  const byNumber = new Map<string, typeof all>();
  for (const one of all) {
    const number = vanNumber(one.key);
    byNumber.set(number, [...(byNumber.get(number) ?? []), one]);
  }
  const own = all.find((one) => one.id === vanId);
  const drivers = [...people];
  const notes = [own?.issue ?? "", own?.note ?? ""];
  for (const doc of repairs.docs) {
    const title = said(doc.get("title"));
    if (findVan(title, byKey, byNumber)?.id !== vanId) continue;
    drivers.push(said(doc.get("driverName")));
    notes.push(splitCode(title).rest);
  }
  const names = new Set(drivers.flatMap((one) => one.toLowerCase().split(/[^\p{L}]+/u)).filter((one) => one.length > 2));
  return notes
    .map((note) => note.replace(/\p{L}+/gu, (word) => (names.has(word.toLowerCase()) ? "" : word)).replace(/\s+/g, " ").trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 20);
}

async function photoPairs(night: string, vanId: string, { pre, post, views }: Trip): Promise<PhotoPair[]> {
  const own = `dvic/${night}/${vanId}/`;
  const open = async (path = "") => {
    if (!path.startsWith(own)) throw new AiError("photos", "A photo is not where it should be.");
    const [bytes] = await getAdminBucket().file(path).download();
    return { bytes, type: path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg" };
  };
  let pairs: PhotoPair[];
  try {
    pairs = await Promise.all(
      views.map(async (view) => {
        const [before, after] = await Promise.all([
          pre?.photos[view] ? open(pre.photos[view].path) : null,
          open(post.photos[view]?.path),
        ]);
        return { view, pre: before, post: after };
      }),
    );
  } catch (error) {
    throw new AiError("photos", error instanceof Error ? error.message : "The photos did not open.");
  }
  const size = pairs.reduce((sum, one) => sum + (one.pre?.bytes.length ?? 0) + one.post.bytes.length, 0);
  if (size > MAX_BYTES) throw new AiError("photos", `The photos are ${size} bytes together.`);
  return pairs;
}

/** Compare a van's photos if they are ready and nobody else is. Never throws for a failed try. */
export async function checkPhotos(night: string, vanId: string): Promise<void> {
  const job = await claim(night, vanId);
  if (!job) return;
  const { post, pre, views, alone, model, leaseId, tries } = job;

  let looked: Inspected = { result: null, error: null, tokensIn: 0, tokensOut: 0, cost: 0, findMs: 0 };
  const began = Date.now();
  try {
    const [pairs, known] = await Promise.all([
      photoPairs(night, vanId, job),
      knownIssues(vanId, [post.driverName, pre?.driverName ?? ""]),
    ]);
    looked = await inspect(PROVIDERS[model.provider], model, pairs, known, tries === 1);
  } catch (problem) {
    looked.error = problem instanceof AiError ? problem : new AiError("busy", String(problem));
  }
  const { result, error, tokensIn, tokensOut, cost, findMs } = looked;
  if (error) console.error(`DVIC photos of ${vanId}, try ${tries}: ${error.code}, ${error.message}`);

  await getAdminDb().runTransaction(async (transaction) => {
    const [stored, want] = await Promise.all([
      transaction.get(vanNightRef(night, vanId)),
      transaction.get(wantRef(night, vanId)),
    ]);
    const now = Timestamp.now();
    // Paid for, whoever holds the van by now.
    transaction.set(
      tallyRef(),
      {
        cost: FieldValue.increment(cost),
        ...(result ? { error: "", errorAt: null } : { error: error!.code, errorAt: now }),
      },
      { merge: true },
    );
    const was = stored.get("ai")?.[post.id];
    if (was?.leaseId !== leaseId) return;

    const more = !result && error!.code === "photos" && cost === 0 && tries < TRIES;
    const nextAt = Timestamp.fromMillis(now.toMillis() + AGAIN_MS * tries);
    const common = {
      at: now,
      leaseId: "",
      ms: Date.now() - began,
      findMs,
      tokensIn: (Number(was.tokensIn) || 0) + tokensIn,
      tokensOut: (Number(was.tokensOut) || 0) + tokensOut,
      cost: (Number(was.cost) || 0) + cost,
    };
    const missing = PHOTO_VIEWS.filter((view) => !views.includes(view)).map((view) => ({ view, reason: "noPhoto" }));
    transaction.set(
      stored.ref,
      {
        ai: {
          [post.id]: result
            ? {
                ...common,
                state: "done",
                error: "",
                findings: result.findings.map((one, index) => ({ ...one, id: `f${index + 1}`, decision: null })),
                skipped: [...result.skipped, ...missing],
                already: result.already,
                alone,
              }
            : { ...common, state: more ? "waiting" : "failed", error: error!.code, nextAt },
        },
      },
      { merge: true },
    );
    if (want.exists) transaction.update(want.ref, more ? { aiNextAt: nextAt } : { aiNight: "" });
  });
}

/** Vans whose comparing was cut off, or is due another try. */
export async function checksDue(night: string): Promise<string[]> {
  const waiting = await getAdminDb().collection("dvicWants").where("aiNight", "==", night).get();
  return waiting.docs
    .filter((doc) => ms(doc.get("aiNextAt")) <= Date.now())
    .slice(0, 3)
    .map((doc) => String(doc.get("vanId")));
}

/** What the closer said about one finding. False when it is not there. */
export async function decide(
  { night, vanId, inspectionId, findingId }: { night: string; vanId: string; inspectionId: string; findingId: string },
  decision: Decision,
  by: string,
): Promise<boolean> {
  return getAdminDb().runTransaction(async (transaction) => {
    const stored = await transaction.get(vanNightRef(night, vanId));
    const own = stored.get("ai")?.[inspectionId];
    const findings: (Finding & Record<string, unknown>)[] = Array.isArray(own?.findings) ? own.findings : [];
    if (!findings.some((one) => one.id === findingId)) return false;
    transaction.set(
      stored.ref,
      {
        ai: {
          [inspectionId]: {
            findings: findings.map((one) =>
              one.id === findingId ? { ...one, decision, decidedBy: by, decidedAt: Timestamp.now() } : one,
            ),
          },
        },
      },
      { merge: true },
    );
    return true;
  });
}
