import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { stationNightKey } from "@/lib/constants";
import {
  CONNECTOR_ALIVE_MS,
  CONNECTOR_DEAD_MS,
  byTime,
  PHOTO_TRIES,
  photosWanted,
  onNight,
  onShift,
  readAlertPeople,
  readConnector,
  readInspections,
  type ConnectorState,
  type DvicInspection,
  type DvicPhotos,
} from "@/lib/dvic";
import { getAdminDb } from "@/lib/firebase/admin";
import { sendEmail } from "@/lib/server/email";

/**
 * The server's half of the DVIC check. Every write to these collections is
 * made here, with the service account; clients only ever read the first two.
 *
 *   dvicNights/{night}/vans/{vanId}   what is known about a van tonight
 *   dvicMeta/connector                whether a laptop is working for us
 *   dvicMeta/asked                    when a closer last asked for any van
 *   dvicMeta/ai                       tonight's photo comparing: calls, cost, trouble
 *   dvicWants/{night}_{vanId}         the queue, closed to clients
 *   dvicConnections/{id}              connected laptops, closed to clients
 *   dvicPairing/{hash}                pairing codes waiting, closed to clients
 *   dvicLinks/{vanId}                 a van's own page in Cortex, closed too
 *
 * No time here ever comes from the laptop's clock except an inspection's own.
 * A read is dated by when the server handed the job out.
 */

export const NO_STORE = { "Cache-Control": "no-store" } as const;

/** A route's answer, never cached. */
export const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: NO_STORE });
export const refuse = (error: string, status: number) => reply({ error }, status);

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const newSecret = () => randomBytes(32).toString("base64url");

export const connections = () => getAdminDb().collection("dvicConnections");
export const pairings = () => getAdminDb().collection("dvicPairing");
const connectorRef = () => getAdminDb().doc("dvicMeta/connector");
/** When a van was last asked for. One small document, so it is cheap to watch. */
const askedRef = () => getAdminDb().doc("dvicMeta/asked");
export const wantRef = (night: string, vanId: string) =>
  getAdminDb().doc(`dvicWants/${night}_${vanId}`);
export const vanNightRef = (night: string, vanId: string) =>
  getAdminDb().doc(`dvicNights/${night}/vans/${vanId}`);
export const linkRef = (vanId: string) => getAdminDb().doc(`dvicLinks/${vanId}`);

/** A document id we made, before it goes into a path. */
export const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** Which laptop is calling, or null: unknown, disconnected or a bad token. */
export async function requireLaptop(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const [id, secret, extra] = header.startsWith("Bearer ") ? header.slice(7).trim().split(".") : [];
  if (!isId(id) || !secret || extra !== undefined) return null;
  const snapshot = await connections().doc(id).get();
  const data = snapshot.data();
  if (!data || data.revokedAt || typeof data.tokenHash !== "string") return null;
  const mine = Buffer.from(sha256(secret), "hex");
  const real = Buffer.from(data.tokenHash, "hex");
  return mine.length === real.length && timingSafeEqual(mine, real) ? { id, data } : null;
}

export async function dvicEnabled(): Promise<boolean> {
  return (await getAdminDb().doc("settings/dvic").get()).data()?.enabled === true;
}

/** Tonight's key, and whether there is a night on it that has not ended. */
export async function tonightNow() {
  const night = stationNightKey();
  const session = (await getAdminDb().doc(`sessions/${night}`).get()).data();
  return { night, open: session !== undefined && session.status !== "closed" };
}

/* ------------------------------------------------------------- heartbeat */

/** Often enough for the 3-minute line, seldom enough not to wake every phone. */
const SEEN_EVERY_MS = 50_000;

/**
 * Record that a laptop is there and how it is doing. With several connected
 * the station is fine while any one of them is.
 */
export async function noteLaptop(id: string, data: FirebaseFirestore.DocumentData, own: ConnectorState, version: string) {
  const now = Date.now();
  const at = Timestamp.fromMillis(now);
  const seen = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);
  if (data.state !== own || data.version !== version || now - seen(data.lastSeenAt) > SEEN_EVERY_MS) {
    await connections().doc(id).update({ lastSeenAt: at, state: own, version });
  }

  let state = own;
  if (own !== "ok") {
    const others = await connections().where("revokedAt", "==", null).get();
    const covered = others.docs.some(
      (doc) =>
        doc.id !== id &&
        doc.get("state") === "ok" &&
        now - seen(doc.get("lastSeenAt")) < CONNECTOR_ALIVE_MS,
    );
    if (covered) state = "ok";
  }

  const was = (await connectorRef().get()).data();
  if (
    was?.state !== state ||
    now - seen(was?.lastSeenAt) > SEEN_EVERY_MS ||
    (state === "ok" && was?.outage)
  ) {
    await connectorRef().set(
      { lastSeenAt: at, state, version, ...(state === "ok" ? { outage: null } : {}) },
      { merge: true },
    );
  }
  return state;
}

/** Nothing connected any more: say so, rather than "not seen since". */
export async function forgetConnectorIfAlone() {
  const left = await connections().where("revokedAt", "==", null).limit(1).get();
  if (left.empty) await connectorRef().delete();
}

/* ----------------------------------------------------------------- alert */

const ALERT_WORDS: Record<string, { subject: string; line: string }> = {
  signedOut: {
    subject: "The DVIC laptop is signed out of Cortex",
    line: "Sign in to Cortex again in Chrome on the DVIC laptop, and leave the tab open.",
  },
  blocked: {
    subject: "Cortex is not letting the DVIC laptop in",
    line: "Open Cortex on the DVIC laptop and do what the page asks, then leave the tab open.",
  },
  offline: {
    subject: "The DVIC laptop has stopped answering",
    line: "Check that the DVIC laptop is on, awake and online, with Chrome open.",
  },
};

/** How long a claimed send has before another request may try it again. */
const CLAIM_MS = 60_000;

/** One email per outage per night, to whoever is on shift. */
export async function alertOutage(kind: "signedOut" | "blocked" | "offline", night: string) {
  const db = getAdminDb();
  const people = readAlertPeople((await db.doc("dvicAlerts/schedule").get()).data()?.people);
  const to = onShift(people, night);
  if (to.length === 0) return;

  const id = await db.runTransaction(async (transaction) => {
    const data = (await transaction.get(connectorRef())).data();
    if (!data) return null;
    const was = data.outage?.night === night ? data.outage : null;
    const now = Date.now();
    if (was?.sent || (was && now - was.claimedAt < CLAIM_MS)) return null;
    const outage = { night, id: was?.id ?? randomBytes(6).toString("hex"), claimedAt: now, sent: false };
    transaction.update(connectorRef(), { outage });
    return outage.id as string;
  });
  if (!id) return;

  const { subject, line } = ALERT_WORDS[kind];
  const rest = "Until then the closer sees “DVIC not checked” and has to ask each driver.";
  await sendEmail({
    to,
    subject,
    text: `${line}\n\n${rest}`,
    html: `<p>${line}</p><p>${rest}</p>`,
    idempotencyKey: `dvic-${night}-${id}`,
  });
  await db.runTransaction(async (transaction) => {
    const data = (await transaction.get(connectorRef())).data();
    if (data?.outage?.id === id) transaction.update(connectorRef(), { "outage.sent": true });
  });
}

/** A dead laptop cannot say so itself. The closer asking is when it matters. */
export async function alertIfDead(night: string) {
  const connector = readConnector((await connectorRef().get()).data());
  if (!connector || Date.now() - connector.lastSeenAt < CONNECTOR_DEAD_MS) return;
  await alertOutage("offline", night);
}

/* ----------------------------------------------------------------- queue */

const LEASE_MS = 90_000;
/** He is probably still in the yard: look often. After that, now and then. */
const SOON_MS = 45_000;
const LATER_MS = 3 * 60_000;
const YARD_MS = 20 * 60_000;
const AFTER_ERROR_MS = 2 * 60_000;

const ms = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);

export type DvicJob = {
  night: string;
  vanId: string;
  leaseId: string;
  van: string;
  vin: string;
  /** The van's page in Cortex, once found. */
  cortexId: string;
  /** When a closer asked for it. The same clock as `asked` in a peek. */
  askedAt: number;
};

/**
 * The next van to read, held for this laptop alone for a minute and a half.
 *
 * Only vans a closer has saved are ever in here. One nobody has looked at
 * since it was asked for comes first; then whichever has waited longest.
 */
export async function leaseJob(night: string, laptopId: string): Promise<DvicJob | null> {
  const db = getAdminDb();
  const leased = await db.runTransaction(async (transaction) => {
    const now = Date.now();
    const waiting = await transaction.get(
      db.collection("dvicWants").where("pendingNight", "==", night),
    );
    const ready = waiting.docs
      .map((doc) => ({ ref: doc.ref, data: doc.data() }))
      .filter(({ data }) => ms(data.nextAt) <= now && ms(data.leaseUntil) <= now)
      .map((one) => ({ ...one, fresh: ms(one.data.wantedAt) > ms(one.data.triedAt) }))
      .sort(
        (a, b) =>
          Number(b.fresh) - Number(a.fresh) || ms(a.data.nextAt) - ms(b.data.nextAt),
      );
    const next = ready[0];
    if (!next) return null;
    const leaseId = randomBytes(9).toString("base64url");
    transaction.update(next.ref, {
      leaseId,
      leaseBy: laptopId,
      leaseAt: Timestamp.fromMillis(now),
      leaseUntil: Timestamp.fromMillis(now + LEASE_MS),
    });
    return { vanId: next.data.vanId as string, leaseId, askedAt: ms(next.data.wantedAt) };
  });
  if (!leased) return null;

  const [van, link] = await Promise.all([
    db.doc(`vans/${leased.vanId}`).get(),
    linkRef(leased.vanId).get(),
  ]);
  if (!van.exists) {
    // Removed from the database since. Nothing left to look up.
    await wantRef(night, leased.vanId).update({ pendingNight: "" });
    return null;
  }
  const said = (value: unknown) => (typeof value === "string" ? value : "");
  return { night, ...leased, van: said(van.get("van")), vin: said(van.get("vin")), cortexId: said(link.get("cortexId")) };
}

/** Most inspections one van can have in a night. Far more than it ever will. */
const MAX_INSPECTIONS = 40;

export type ReportedInspection = Omit<DvicInspection, "id" | "photos" | "photoTries">;

/** The other way round from `readInspections`. */
const toStore = (all: DvicInspection[]) =>
  all.map((one) => ({ ...one, at: Timestamp.fromMillis(one.at) }));

/**
 * What one laptop found. Safe to repeat, and safe out of order.
 *
 * Inspections are only ever added. Only the laptop still holding the van's
 * lease can say how fresh the answer is, so a report that turns up late adds
 * what it saw and changes nothing else.
 *
 * Gives back the inspections whose photos are still wanted, or null when
 * nobody asked for the van.
 */
export async function saveReport(
  { night, vanId, leaseId }: { night: string; vanId: string; leaseId: string },
  result: { error: string } | { inspections: ReportedInspection[] },
): Promise<DvicInspection[] | null> {
  return getAdminDb().runTransaction(async (transaction) => {
    const [want, stored] = await Promise.all([
      transaction.get(wantRef(night, vanId)),
      transaction.get(vanNightRef(night, vanId)),
    ]);
    const queue = want.data();
    if (!queue) return null;
    const holds = queue.leaseId === leaseId;
    const now = Date.now();
    const patch: Record<string, unknown> = {};
    let done = false;
    let photos: DvicInspection[] = [];

    if ("inspections" in result) {
      const known = new Map(
        readInspections(stored.get("inspections")).map((one) => [one.id, one]),
      );
      for (const one of result.inspections) {
        if (!onNight(one.at, night)) continue;
        const id = sha256(`${vanId}|${one.phase}|${one.at}|${one.driverName}`).slice(0, 24);
        const was = known.get(id);
        known.set(id, {
          ...one,
          id,
          photoCount: one.photoCount ?? was?.photoCount ?? null,
          photos: was?.photos ?? {},
          photoTries: was?.photoTries ?? 0,
        });
      }
      const all = [...known.values()].sort(byTime).slice(-MAX_INSPECTIONS);
      patch.inspections = toStore(all);
      photos = photosWanted(all);
      // Kept in the queue until its photos are in, in case the laptop is called away.
      done = all.at(-1)?.phase === "post" && photos.length === 0;
      if (holds) {
        patch.readAt = queue.leaseAt;
        patch.readError = "";
      }
    } else if (holds) {
      patch.readError = result.error;
    }

    if (holds) {
      patch.triedAt = queue.leaseAt;
      const askedSince = ms(queue.wantedAt) > ms(queue.leaseAt);
      const wait = askedSince
        ? 0
        : "error" in result
          ? AFTER_ERROR_MS
          : now - ms(queue.wantedAt) < YARD_MS
            ? SOON_MS
            : LATER_MS;
      transaction.update(want.ref, {
        triedAt: queue.leaseAt,
        leaseId: "",
        leaseUntil: Timestamp.fromMillis(0),
        nextAt: Timestamp.fromMillis(now + wait),
        ...(done && !askedSince ? { pendingNight: "" } : {}),
      });
    }
    if (Object.keys(patch).length > 0) transaction.set(stored.ref, patch, { merge: true });
    return photos;
  });
}

/** Change one stored inspection. Null when it is not there, else whether the van's photos are all in. */
async function changeInspection(
  { night, vanId, inspectionId }: { night: string; vanId: string; inspectionId: string },
  change: (one: DvicInspection) => DvicInspection,
): Promise<{ allIn: boolean } | null> {
  return getAdminDb().runTransaction(async (transaction) => {
    const [want, stored] = await Promise.all([
      transaction.get(wantRef(night, vanId)),
      transaction.get(vanNightRef(night, vanId)),
    ]);
    const all = readInspections(stored.get("inspections"));
    const index = all.findIndex((one) => one.id === inspectionId);
    if (index === -1) return null;
    all[index] = change(all[index]);
    transaction.update(stored.ref, { inspections: toStore(all) });
    const askedSince = ms(want.get("wantedAt")) > ms(want.get("triedAt"));
    const allIn = all.at(-1)?.phase === "post" && photosWanted(all).length === 0;
    if (want.exists && allIn) {
      // On the list to be compared, should the one starting it now not finish.
      transaction.update(want.ref, {
        aiNight: night,
        aiNextAt: Timestamp.now(),
        ...(askedSince ? {} : { pendingNight: "" }),
      });
    }
    return { allIn };
  });
}

type WhichInspection = { night: string; vanId: string; inspectionId: string };

export async function hasInspection({ night, vanId, inspectionId }: WhichInspection) {
  const stored = await vanNightRef(night, vanId).get();
  return readInspections(stored.get("inspections")).some((one) => one.id === inspectionId);
}

/** Photos are in Storage: note them on their inspection. */
const withPhotos = (one: DvicInspection, photos: DvicPhotos): DvicInspection => ({
  ...one,
  photos: { ...one.photos, ...photos },
});
export const addPhotos = (which: WhichInspection, photos: DvicPhotos, count?: number) =>
  changeInspection(which, (one) =>
    count === undefined ? withPhotos(one, photos) : seen(withPhotos(one, photos), count, false),
  );

/**
 * The laptop has been through an inspection's photos and Cortex had this many.
 * None at all is only believed after a few tries: they can arrive after it.
 * A pre-trip is hours old, so there Cortex saying "none" itself is enough.
 */
function seen(one: DvicInspection, count: number, saidNone: boolean): DvicInspection {
  const photoTries = one.photoTries + 1;
  const known = count > 0 || photoTries >= PHOTO_TRIES || (saidNone && one.phase === "pre");
  return { ...one, photoTries, photoCount: known ? count : one.photoCount };
}
export const photosSeen = (which: WhichInspection, count: number, saidNone = false) =>
  changeInspection(which, (one) => seen(one, count, saidNone));

/** The last time any van was asked for, or 0. */
export async function lastAsked(): Promise<number> {
  return ms((await askedRef().get()).get("at"));
}

/** Put a van at the front. False when it was asked for a moment ago already. */
export async function askFor(
  { night, vanId, entryId, again }: { night: string; vanId: string; entryId: string; again: boolean },
  tooSoonMs: number,
): Promise<boolean> {
  return getAdminDb().runTransaction(async (transaction) => {
    const [want, stored] = await Promise.all([
      transaction.get(wantRef(night, vanId)),
      transaction.get(vanNightRef(night, vanId)),
    ]);
    const now = Date.now();
    const wants = stored.get("wants") ?? {};
    const first = !(entryId in wants);
    if (!first && (!again || now - ms(want.get("wantedAt")) < tooSoonMs)) return false;
    if (first && Object.keys(wants).length >= 10) return false;

    const at = Timestamp.fromMillis(now);
    transaction.set(
      want.ref,
      { vanId, pendingNight: night, wantedAt: at, nextAt: at },
      { merge: true },
    );
    transaction.set(
      stored.ref,
      {
        vanId,
        askedAt: at,
        updatedAt: FieldValue.serverTimestamp(),
        ...(first ? { wants: { [entryId]: at } } : {}),
      },
      { merge: true },
    );
    transaction.set(askedRef(), { at });
    return true;
  });
}
