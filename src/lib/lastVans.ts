import type { VanCheckField } from "@/lib/constants";
import { boxValue, DEFAULT_FORM, type FormBox } from "@/lib/formBoxes";
import { nameKey } from "@/lib/names";
import { TRAINER_WAVE } from "@/lib/waves";
import { openedAndLeft } from "@/lib/openedForms";
import type { Entry, OpenerRow, RosterEntry } from "@/lib/types";

/**
 * Who had each van last, and how it was left.
 *
 * Put together from the nights already on record. The closing sheet is the
 * word on it: that is the van the closer saw come in. The opener's list fills
 * in a driver who was ticked as launched and never got a row at closing.
 *
 * Pure, so it can be tested without Firestore.
 */

/** How many days back to look for whoever had a van last. */
export const DAYS_BACK = 7;

/** The van half of a closing row: all this needs, and all Fleet is given. */
export type ClosedVan = Pick<
  Entry,
  | "seq"
  | "driverId"
  | "fullName"
  | "isTrainer"
  | "secondTrip"
  | "van"
  | "vanOk"
  | "vanIssues"
  | "grounded"
  | "clockOut"
  | "clockOutManual"
  | "extraChecks"
  | VanCheckField
>;

export type TodayVan = Pick<OpenerRow, "van" | "fullName">;

export type PastNight = {
  nightKey: string;
  entries: readonly ClosedVan[];
  rows: readonly Pick<OpenerRow, "fullName" | "nameKey" | "van" | "wave" | "launched">[];
  roster: readonly Pick<RosterEntry, "driverId" | "fullName" | "openerName">[];
};

/** Past rows with anything on them: a form opened and left was nobody's van. */
export function closedVans(entries: readonly Entry[]): ClosedVan[] {
  return entries.filter((entry) => !openedAndLeft(entry));
}

/** One driver, in one van, on one day. */
export type VanUse = {
  nightKey: string;
  driver: string;
  /** "" when he is only on the launch list and dispatch never had him. */
  driverId: string;
  /** His row at closing, or null when he is only on the launch list. */
  entry: ClosedVan | null;
};

export type VanHistory = {
  key: string;
  van: string;
  /** Newest first. Empty when nobody had it in the days looked at. */
  uses: VanUse[];
  /** Who has it on today's list, or "". */
  today: string;
};

/** The database's van for a number however it was typed, or as written. */
export type ResolveVan = (written: string) => { key: string; van: string } | null;

/** The walk round the van: what a driver would report the next morning. */
export const WALK_ROUND: readonly VanCheckField[] = [
  "coolant",
  "wiperFluid",
  "tires",
  "lights",
  "doors",
  "fuel",
];

/** The walk-round checks still on the form that came out a given way, by name. */
export function checksThatAre(
  entry: ClosedVan,
  value: boolean | null,
  boxes: readonly FormBox[] = DEFAULT_FORM.above,
): string[] {
  return WALK_ROUND.flatMap((field) => boxes.filter((box) => box.id === field))
    .filter((box) => boxValue(entry, box.id) === value)
    .map((box) => box.label);
}

/** Something was written, crossed or grounded against the van that night. */
export function hadProblem(entry: ClosedVan | null, boxes?: readonly FormBox[]): boolean {
  return (
    entry !== null &&
    (entry.grounded ||
      entry.vanOk === false ||
      entry.vanIssues.trim() !== "" ||
      checksThatAre(entry, false, boxes).length > 0)
  );
}

/** At least one walk-round check nobody made, or no closing row at all. */
export function leftUnchecked(entry: ClosedVan | null, boxes?: readonly FormBox[]): boolean {
  return entry === null || checksThatAre(entry, null, boxes).length > 0;
}

/** The night before a night, as a key. */
export function nightBefore(nightKey: string, days = 1): string {
  const calendar = new Date(`${nightKey}T00:00:00Z`);
  calendar.setUTCDate(calendar.getUTCDate() - days);
  return calendar.toISOString().slice(0, 10);
}

/** "Yesterday", or "Mon 21 Dec". */
export function dayLabel(day: string, nightKey: string): string {
  if (day === nightBefore(nightKey)) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  })
    .format(new Date(`${day}T00:00:00Z`))
    .replace(",", "");
}

/** When he was clocked out, to put two drivers of one van in order. */
function finishedAt(entry: ClosedVan): number {
  return entry.clockOut?.toMillis() ?? 0;
}

function usesOf(night: PastNight): { written: string; use: VanUse }[] {
  const { nightKey } = night;
  const entries = night.entries
    .filter((entry) => entry.van.trim() && !entry.isTrainer)
    // The last one back had it last; a second trip came after the first.
    .sort(
      (a, b) =>
        finishedAt(b) - finishedAt(a) ||
        Number(b.secondTrip) - Number(a.secondTrip) ||
        b.seq - a.seq,
    );

  // Everyone the closer has a row for, under dispatch's spelling and the
  // opener's: his van is the one on that row, whatever the morning said.
  const closed = new Set(night.entries.map((entry) => nameKey(entry.fullName)));
  const drivers = new Set(night.entries.map((entry) => entry.driverId));
  for (const line of night.roster) {
    if (line.openerName && drivers.has(line.driverId)) closed.add(nameKey(line.openerName));
  }

  return [
    ...entries.map((entry) => ({
      written: entry.van,
      use: { nightKey, driver: entry.fullName, driverId: entry.driverId, entry },
    })),
    ...night.rows
      .filter(
        (row) =>
          row.launched &&
          row.van.trim() &&
          row.wave !== TRAINER_WAVE &&
          !closed.has(row.nameKey),
      )
      .map((row) => ({
        written: row.van,
        use: {
          nightKey,
          driver: row.fullName,
          driverId:
            night.roster.find(
              (line) => nameKey(line.openerName || line.fullName) === row.nameKey,
            )?.driverId ?? "",
          entry: null,
        },
      })),
  ];
}

/**
 * Every van anybody had in the nights given, plus every van on today's list,
 * in van order. `nights` can come in any order.
 */
export function vanHistories(
  nights: readonly PastNight[],
  today: readonly TodayVan[],
  resolve: ResolveVan,
): VanHistory[] {
  const byKey = new Map<string, VanHistory>();
  const historyOf = (written: string) => {
    const van = resolve(written);
    if (!van) return null;
    let history = byKey.get(van.key);
    if (!history) {
      history = { key: van.key, van: van.van, uses: [], today: "" };
      byKey.set(van.key, history);
    }
    return history;
  };

  for (const night of [...nights].sort((a, b) => b.nightKey.localeCompare(a.nightKey))) {
    for (const { written, use } of usesOf(night)) historyOf(written)?.uses.push(use);
  }
  for (const row of today) {
    const history = row.van.trim() ? historyOf(row.van) : null;
    if (history && !history.today) history.today = row.fullName;
  }

  return [...byKey.values()].sort((a, b) =>
    a.van.localeCompare(b.van, undefined, { numeric: true, sensitivity: "base" }),
  );
}
