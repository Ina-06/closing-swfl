"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { readEntries } from "@/lib/db/entries";
import { readOpenerRows } from "@/lib/db/openings";
import { readRoster } from "@/lib/db/sessions";
import {
  closedVans,
  DAYS_BACK,
  nightBefore,
  vanHistories,
  type PastNight,
  type TodayVan,
  type VanHistory,
} from "@/lib/lastVans";
import { findVan, vanKey } from "@/lib/vans";
import type { VanRecord } from "@/lib/types";

/** Past nights hardly change, so opening the form again soon reads nothing. */
const FRESH_MS = 5 * 60_000;

/** The past days straight from Firestore, for whoever may read a night. */
function readNights(nightKey: string): Promise<PastNight[]> {
  return Promise.all(
    Array.from({ length: DAYS_BACK }, async (_, index) => {
      const key = nightBefore(nightKey, index + 1);
      const [entries, rows, roster] = await Promise.all([
        readEntries(key),
        readOpenerRows(key),
        readRoster(key),
      ]);
      return { nightKey: key, entries: closedVans(entries), rows, roster };
    }),
  );
}

/**
 * Who had each van last. Nothing is read until `load`: most of the time
 * nobody asks.
 */
export function useLastVans(
  nightKey: string,
  today: readonly TodayVan[],
  vansDb: {
    byKey: ReadonlyMap<string, VanRecord>;
    byNumber: ReadonlyMap<string, readonly VanRecord[]>;
  },
  /** Where the past days come from: Fleet has to ask the server for them. */
  read: (nightKey: string) => Promise<PastNight[]> = readNights,
) {
  const [nights, setNights] = useState<PastNight[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const readAt = useRef(0);
  const reading = useRef(false);

  const load = useCallback(async () => {
    if (reading.current || Date.now() - readAt.current < FRESH_MS) return;
    reading.current = true;
    setError(null);
    try {
      const past = await read(nightKey);
      // With no signal Firestore answers from the phone's own copy, which may
      // have nothing in it. That is not the same as nobody having had a van.
      const offline = !navigator.onLine;
      if (offline && past.every((night) => night.entries.length + night.rows.length === 0)) {
        throw new Error("offline, and nothing saved on this phone");
      }
      setNights(past);
      if (!offline) readAt.current = Date.now();
    } catch (err) {
      console.warn("Could not read the past nights:", err);
      setError("Could not read the past days. Check the signal and try again.");
    } finally {
      reading.current = false;
    }
  }, [nightKey, read]);

  const { byKey, byNumber } = vansDb;
  const vans = useMemo<VanHistory[] | null>(
    () =>
      nights &&
      vanHistories(nights, today, (written) => {
        const record = findVan(written, byKey, byNumber);
        if (record) return { key: record.key, van: record.van };
        const key = vanKey(written);
        return key ? { key, van: written.trim() } : null;
      }),
    [nights, today, byKey, byNumber],
  );

  return { vans, error, load };
}
