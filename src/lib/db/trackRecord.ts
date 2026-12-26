"use client";

import { useEffect, useState } from "react";
import { readDriverEntries } from "@/lib/db/entries";
import { readDriverRows } from "@/lib/db/openings";
import { nightBefore } from "@/lib/lastVans";
import { RECORD_DAYS, RECORD_LOOKBACK, workedDay, type WorkedDay } from "@/lib/trackRecord";

/** Nights read at once. Most DAs' last three shifts are in the first handful. */
const AT_ONCE = 7;

/** Kept while the app is open: a past night hardly changes. */
const seen = new Map<string, WorkedDay[]>();

async function readRecord(
  nightKey: string,
  driverId: string,
  names: readonly string[],
): Promise<WorkedDay[]> {
  const days: WorkedDay[] = [];
  for (let back = 1; back <= RECORD_LOOKBACK && days.length < RECORD_DAYS; back += AT_ONCE) {
    const nights = Array.from({ length: AT_ONCE }, (_, index) => nightBefore(nightKey, back + index));
    const read = await Promise.all(
      nights.map(async (night) => {
        const [entries, rows] = await Promise.all([
          readDriverEntries(night, driverId),
          // A code for closing only may not read an opening. The rest still shows.
          readDriverRows(night, names).catch(() => []),
        ]);
        return workedDay(night, entries, rows);
      }),
    );
    days.push(...read.filter((day): day is WorkedDay => day !== null));
  }
  return days.slice(0, RECORD_DAYS);
}

/** One DA's last shifts, read when this mounts: when somebody asks, never before. */
export function useTrackRecord(nightKey: string, driverId: string, names: readonly string[]) {
  const key = `${nightKey}:${driverId}`;
  const [days, setDays] = useState<WorkedDay[] | null>(seen.get(key) ?? null);
  const [error, setError] = useState(false);
  const spelled = names.join("|");

  useEffect(() => {
    if (seen.has(key)) return;
    let gone = false;
    readRecord(nightKey, driverId, spelled.split("|"))
      .then((read) => {
        // With no signal the phone answers from its own copy, which may be empty.
        if (read.length === 0 && !navigator.onLine) throw new Error("offline");
        if (navigator.onLine) seen.set(key, read);
        if (!gone) setDays(read);
      })
      .catch((err: unknown) => {
        console.warn("Could not read the track record:", err);
        if (!gone) setError(true);
      });
    return () => {
      gone = true;
    };
  }, [key, nightKey, driverId, spelled]);

  return { days, error };
}
