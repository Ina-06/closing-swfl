import { stationNightKey } from "@/lib/constants";

/**
 * The Post DVIC check: what is known about a van tonight, and what to say.
 *
 * Pure, so every answer can be tested without Firestore or React. Times are
 * milliseconds; the readers below turn Firestore's into them.
 *
 * One rule runs through the file: never "not done" unless Cortex was read
 * recently enough to know. Everything else is "not checked".
 */

/** How long a "not done" can be trusted. The driver may be doing it right now. */
export const NOT_DONE_FRESH_MS = 5 * 60_000;
/** A laptop not heard from for this long is not working for us. */
export const CONNECTOR_ALIVE_MS = 3 * 60_000;
/** How long the card says "checking" before it stops promising an answer. */
export const CHECKING_MS = 3 * 60_000;
/** A dead laptop is worth an email after this long. */
export const CONNECTOR_DEAD_MS = 5 * 60_000;
/** Between two taps on Check again. The server holds the same line. */
export const CHECK_AGAIN_MS = 15_000;

export type DvicPhase = "pre" | "post";

/** The six photos of an inspection, in the order Cortex has them. */
export const PHOTO_VIEWS = ["front", "driver", "back", "passenger", "cab", "cargo"] as const;
export type DvicPhotoView = (typeof PHOTO_VIEWS)[number];
export type DvicPhoto = { path: string; width: number; height: number };
export type DvicPhotos = Partial<Record<DvicPhotoView, DvicPhoto>>;
/** How often an inspection's photos are gone back for before leaving it. */
export const PHOTO_TRIES = 3;

export type DvicInspection = {
  id: string;
  phase: DvicPhase;
  at: number;
  driverName: string;
  /** As Cortex writes it: "Passed". */
  result: string;
  /** How many Cortex has. Null until known, 0 for an inspection with none. */
  photoCount: number | null;
  /** The ones we have a copy of. */
  photos: DvicPhotos;
  photoTries: number;
};

export const READ_ERRORS = [
  "signedOut",
  "blocked",
  "vanNotFound",
  "pageChanged",
  "network",
] as const;
export type DvicReadError = (typeof READ_ERRORS)[number];

export const CONNECTOR_STATES = ["ok", "signedOut", "blocked", "pageChanged"] as const;
export type ConnectorState = (typeof CONNECTOR_STATES)[number];

export type DvicVan = {
  vanId: string;
  inspections: DvicInspection[];
  /** When the page behind the last good read was opened. */
  readAt: number | null;
  /** The same for the last try, good or not. */
  triedAt: number | null;
  readError: DvicReadError | "";
  /** The last time anybody asked. */
  askedAt: number | null;
  /**
   * When each closing form first asked, by entry id. A van that goes out
   * twice has two, and the second driver is not told about the first one's.
   */
  wants: Record<string, number>;
};

export type DvicConnector = { lastSeenAt: number; state: ConnectorState };

const millis = (value: unknown): number | null =>
  value && typeof (value as { toMillis?: unknown }).toMillis === "function"
    ? (value as { toMillis: () => number }).toMillis()
    : null;
const text = (value: unknown) => (typeof value === "string" ? value : "");

function readPhotos(value: unknown): DvicPhotos {
  const photos: DvicPhotos = {};
  for (const view of PHOTO_VIEWS) {
    const one = (value as DvicPhotos | undefined)?.[view];
    if (typeof one?.path === "string") {
      photos[view] = { path: one.path, width: Number(one.width) || 0, height: Number(one.height) || 0 };
    }
  }
  return photos;
}

/** The stored inspections, oldest first, keeping only entries that are whole. */
export function readInspections(value: unknown): DvicInspection[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item): DvicInspection[] => {
      const at = millis(item?.at);
      const phase = item?.phase;
      if (at === null || (phase !== "pre" && phase !== "post")) return [];
      return [
        {
          id: text(item.id),
          phase,
          at,
          driverName: text(item.driverName),
          result: text(item.result),
          photoCount: typeof item.photoCount === "number" ? item.photoCount : null,
          photos: readPhotos(item.photos),
          photoTries: typeof item.photoTries === "number" ? item.photoTries : 0,
        },
      ];
    })
    .sort(byTime);
}

/**
 * Oldest first. Cortex shows minutes, not seconds: a pre-trip and a post-trip
 * in the same minute are read as pre then post.
 */
export function byTime(a: DvicInspection, b: DvicInspection) {
  return a.at - b.at || (a.phase === b.phase ? 0 : a.phase === "pre" ? -1 : 1);
}

export function readDvicVan(data: Record<string, unknown>, vanId: string): DvicVan {
  const wants: Record<string, number> = {};
  for (const [id, at] of Object.entries((data.wants as object) ?? {})) {
    const when = millis(at);
    if (when !== null) wants[id] = when;
  }
  return {
    vanId,
    inspections: readInspections(data.inspections),
    readAt: millis(data.readAt),
    triedAt: millis(data.triedAt),
    readError: READ_ERRORS.includes(data.readError as DvicReadError)
      ? (data.readError as DvicReadError)
      : "",
    askedAt: millis(data.askedAt),
    wants,
  };
}

export function readConnector(data: Record<string, unknown> | undefined): DvicConnector | null {
  const lastSeenAt = millis(data?.lastSeenAt);
  if (!data || lastSeenAt === null) return null;
  return {
    lastSeenAt,
    state: CONNECTOR_STATES.includes(data.state as ConnectorState)
      ? (data.state as ConnectorState)
      : "ok",
  };
}

export type DvicReason =
  | DvicReadError
  /** No laptop has been connected. */
  | "noLaptop"
  /** One is, and it has gone quiet. */
  | "offline"
  /** The van is not in the vans database, so nobody can look it up. */
  | "noVan"
  /** The closer's own request did not get through. */
  | "notSent"
  | "";

export type DvicView =
  | { state: "done"; vanId: string; post: DvicInspection; pre: DvicInspection | null }
  | { state: "checking" }
  | { state: "notDone"; readAt: number }
  | {
      state: "notChecked";
      reason: DvicReason;
      /** When it was last known not to be done, or null. */
      lastNotDone: number | null;
    };

/**
 * The inspections that are this driver's.
 *
 * Everything tonight, until he has been clocked out and somebody else starts
 * the van up: from that pre-trip on it is the next driver's. A post-trip done
 * late, after his clock-out, is still his.
 */
export function inspectionsFor(
  inspections: readonly DvicInspection[],
  clockOut: number | null,
): DvicInspection[] {
  const sorted = [...inspections].sort(byTime);
  if (clockOut === null) return sorted;
  const next = sorted.findIndex((one) => one.phase === "pre" && one.at > clockOut);
  return next === -1 ? sorted : sorted.slice(0, next);
}

/** The pre-trip a post-trip answers: the closest one before it. */
export function preOf(
  inspections: readonly DvicInspection[],
  post: DvicInspection,
): DvicInspection | null {
  const sorted = [...inspections].sort(byTime);
  const before = sorted.slice(0, sorted.findIndex((one) => one.id === post.id));
  const pre = before.filter((one) => one.phase === "pre").at(-1);
  // One already answered by an earlier post-trip belongs to that trip.
  return pre && !before.some((one) => one.phase === "post" && byTime(one, pre) > 0) ? pre : null;
}

/** The inspections of the van's last trip whose photos are still to be copied. */
export function photosWanted(inspections: readonly DvicInspection[]): DvicInspection[] {
  const last = [...inspections].sort(byTime).at(-1);
  if (!last) return [];
  const trip = last.phase === "pre" ? [last] : [last, preOf(inspections, last)];
  return trip.filter(
    (one): one is DvicInspection =>
      one !== null &&
      one.photoTries < PHOTO_TRIES &&
      (one.photoCount === null || Object.keys(one.photos).length < one.photoCount),
  );
}

/**
 * What this phone knows about its own request for one form.
 *
 * It only stands in until the server has written the request down. After that
 * the server's times are compared with each other, so a phone whose clock is
 * a minute fast does not go on saying "checking" over an answer it has.
 */
export type LocalAsk = {
  at: number;
  failed: boolean;
  /** The van's `askedAt` when he tapped. Once it moves, the request is in. */
  before: number | null;
};

export function dvicView({
  van,
  connector,
  entryId,
  clockOut,
  ask = null,
  now,
  open,
}: {
  van: DvicVan | null;
  connector: DvicConnector | null;
  entryId: string;
  clockOut: number | null;
  ask?: LocalAsk | null;
  now: number;
  /** Tonight, and not ended. Anything else shows what is stored and never checks. */
  open: boolean;
}): DvicView {
  const wanted = van?.wants[entryId] ?? null;
  // A read from before he saved the van may be about the driver before him.
  const read =
    van && wanted !== null && van.readAt !== null && van.readAt >= wanted ? van.readAt : null;
  const his = van ? inspectionsFor(van.inspections, clockOut) : [];
  const last = his.at(-1);

  if (van && read !== null && last?.phase === "post") {
    return { state: "done", vanId: van.vanId, post: last, pre: preOf(his, last) };
  }

  const alive =
    connector !== null &&
    connector.state === "ok" &&
    now - connector.lastSeenAt < CONNECTOR_ALIVE_MS;

  // The newest ask, from any phone or this one. Nobody having asked yet is
  // the moment before this phone does.
  const own = ask && !ask.failed && ask.before === (van?.askedAt ?? null) ? ask.at : 0;
  const asked = Math.max(wanted === null ? 0 : (van?.askedAt ?? 0), own);
  const waiting =
    asked === 0 ||
    (now - asked < CHECKING_MS && (own > 0 || asked > (van?.triedAt ?? 0)));
  if (open && alive && waiting && !ask?.failed) return { state: "checking" };

  if (read !== null && now - read <= NOT_DONE_FRESH_MS) return { state: "notDone", readAt: read };

  const reason: DvicReason = !open
    ? ""
    : connector === null
      ? "noLaptop"
      : connector.state !== "ok"
        ? connector.state
        : !alive
          ? "offline"
          : ask?.failed
            ? "notSent"
            : (van?.readError ?? "");
  return { state: "notChecked", reason, lastNotDone: read };
}

/** When it was found not done, for the card and the summary, or null. */
export function missedAt(view: DvicView | null): number | null {
  if (view?.state === "notDone") return view.readAt;
  return view?.state === "notChecked" ? view.lastNotDone : null;
}

/* ---------------------------------------------------------------- alerts */

/** Who is emailed, and on which days. 0 is Sunday, as in `Date`. */
export type AlertPerson = { email: string; days: number[] };
export const MAX_ALERT_PEOPLE = 10;

export const isEmail = (value: string) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value);

export function readAlertPeople(value: unknown): AlertPerson[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item): AlertPerson[] => {
      const email = text(item?.email).trim();
      if (!isEmail(email)) return [];
      const days: unknown[] = Array.isArray(item.days) ? item.days : [];
      return [
        {
          email,
          days: [0, 1, 2, 3, 4, 5, 6].filter((day) => days.includes(day)),
        },
      ];
    })
    .slice(0, MAX_ALERT_PEOPLE);
}

/** Whoever is on for a night. 2 AM on Tuesday is still Monday's shift. */
export function onShift(people: readonly AlertPerson[], nightKey: string): string[] {
  const day = new Date(`${nightKey}T12:00:00Z`).getUTCDay();
  return [...new Set(people.filter((one) => one.days.includes(day)).map((one) => one.email))];
}

/** Whether an inspection belongs to a night, by the station's clock. */
export const onNight = (at: number, nightKey: string) =>
  stationNightKey(new Date(at)) === nightKey;
