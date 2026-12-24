import { stationDateKey, stationInstant, stationTimeInputValue } from "@/lib/constants";
import type { DealershipVisit } from "@/lib/types";

/**
 * Vans away at a dealership or workshop for a big repair.
 *
 * A van keeps its status while it is away; `dealership` on the van names the
 * open visit, and that is what keeps it off the opening. Filling in when it
 * came back closes the visit, which stays as the record of where it was.
 */

export const WORKSHOP_MAX = 80;
export const PO_MAX = 40;

/** A date and a time as the two inputs hold them, in the station's own clock. */
export type WhenFields = { date: string; time: string };

export function whenFields(at: Date): WhenFields {
  return { date: stationDateKey(at), time: stationTimeInputValue(at) };
}

/** The instant behind the two inputs, or null while they are not both filled in. */
export function whenInstant({ date, time }: WhenFields): Date | null {
  const clock = /^(\d{2}):(\d{2})/.exec(time);
  const day = new Date(`${date}T00:00:00Z`);
  if (!clock || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime())) return null;
  const hours = Number(clock[1]);
  // stationInstant reads the small hours as the end of a night. Here 1 AM on
  // the 5th is 1 AM on the 5th.
  if (hours < 4) day.setUTCDate(day.getUTCDate() - 1);
  return stationInstant(day.toISOString().slice(0, 10), hours, Number(clock[2]));
}

/** Away now, longest first; then the finished ones, latest back first. */
export function splitVisits(visits: readonly DealershipVisit[]) {
  const at = (stamp: DealershipVisit["outAt"] | null) => stamp?.toMillis() ?? 0;
  return {
    away: visits.filter((visit) => !visit.inAt).sort((a, b) => at(a.outAt) - at(b.outAt)),
    back: visits.filter((visit) => visit.inAt).sort((a, b) => at(b.inAt) - at(a.inAt)),
  };
}

/** How long it has been, or was, away: "today", "1 day", "12 days". */
export function daysAway(from: Date, to: Date): string {
  const day = (at: Date) => Date.parse(`${stationDateKey(at)}T00:00:00Z`);
  const days = Math.max(0, Math.round((day(to) - day(from)) / 86_400_000));
  return days === 0 ? "same day" : `${days} ${days === 1 ? "day" : "days"}`;
}

export function matchesVisit(visit: DealershipVisit, query: string): boolean {
  const haystack = `${visit.van} ${visit.workshop} ${visit.po} ${visit.issue}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
