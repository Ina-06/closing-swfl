"use client";

import { useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { stationNightKey } from "@/lib/constants";
import { nameKey } from "@/lib/names";
import { normalizeWave, type OpenerLine } from "@/lib/waves";
import type { Opening, OpenerRow, WaveTime } from "@/lib/types";

/**
 * The morning's opener list: who launches in which wave, in which van.
 *
 * `openings/{nightKey}` holds the note at the top (cycle times, spare vans),
 * and `openings/{nightKey}/rows` one document per driver. Keyed by the same
 * night key as the session, so the opening at 6 AM and the close that evening
 * are the same day — and at 4 AM the key moves on and the list is blank again,
 * with nothing deleted.
 */

const COLLECTION = "openings";

export function rowsCollection(nightKey: string) {
  return collection(getDb(), COLLECTION, nightKey, "rows");
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Strings only, keyed by entry id. Anything else in there was not sent. */
function vanSentMap(raw: unknown): Record<string, string> {
  const sent: Record<string, string> = {};
  if (raw && typeof raw === "object") {
    for (const [entryId, van] of Object.entries(raw)) {
      if (typeof van === "string") sent[entryId] = van;
    }
  }
  return sent;
}

/** Filled-in waves only; anything malformed in there was not written by the form. */
function waveTimesOf(raw: unknown): WaveTime[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { wave, routes, time } = item as Record<string, unknown>;
    if (typeof wave !== "string" || !wave) return [];
    const line = { wave, routes: str(routes), time: str(time) };
    return line.routes || line.time ? [line] : [];
  });
}

const BLANK_OPENING: Opening = {
  cycleTimes: "",
  waveTimes: [],
  extraVans: "",
  extraVansAdded: [],
  extraVansRemoved: [],
};

function strings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item: unknown): item is string => typeof item === "string" && item !== "");
}

function toRow(data: DocumentData, id: string): OpenerRow {
  const fullName = str(data.fullName);
  return {
    id,
    wave: typeof data.wave === "string" && data.wave ? data.wave : null,
    fullName,
    nameKey: str(data.nameKey) || nameKey(fullName),
    van: str(data.van),
    route: str(data.route),
    notes: Array.isArray(data.notes)
      ? data.notes.filter((note: unknown): note is string => typeof note === "string" && note !== "")
      : [],
    alert: str(data.alert),
    launched: data.launched === true,
    launchedAt: data.launchedAt ?? null,
    vanSent: vanSentMap(data.vanSent),
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
    updatedBy: str(data.updatedBy),
  };
}

/**
 * The station's night key, kept current.
 *
 * The opener's phone sits open on the dashboard for hours, so it re-checks
 * every minute as well as on focus — a list left open overnight empties
 * itself at 4 AM rather than whenever somebody next taps the screen.
 */
export function useNightKey(): string | null {
  const [nightKey, setNightKey] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setNightKey(stationNightKey());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return nightKey;
}

/** The note at the top of the list, live. Blank until somebody writes one. */
export function useOpening(nightKey: string | null) {
  const [state, setState] = useState<{ key: string; opening: Opening } | null>(
    null,
  );

  useEffect(() => {
    if (!nightKey) return;
    return listen(
      doc(getDb(), COLLECTION, nightKey),
      (snapshot) => {
        const data = snapshot.data() ?? {};
        setState({
          key: nightKey,
          opening: {
            cycleTimes: str(data.cycleTimes),
            waveTimes: waveTimesOf(data.waveTimes),
            extraVans: str(data.extraVans),
            extraVansAdded: strings(data.extraVansAdded),
            extraVansRemoved: strings(data.extraVansRemoved),
          },
        });
      },
      () => setState({ key: nightKey, opening: BLANK_OPENING }),
    );
  }, [nightKey]);

  return state?.key === nightKey ? state.opening : null;
}

/** Every driver on the list, live, in no particular order — the board sorts. */
export function useOpenerRows(nightKey: string | null) {
  const [state, setState] = useState<{ key: string; rows: OpenerRow[] } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!nightKey) return;
    return listen(
      rowsCollection(nightKey),
      (snapshot) => {
        setState({
          key: nightKey,
          rows: snapshot.docs.map((document) =>
            toRow(document.data({ serverTimestamps: "estimate" }), document.id),
          ),
        });
        setError(null);
      },
      (snapshotError) => {
        setState({ key: nightKey, rows: [] });
        setError(snapshotError.message);
      },
    );
  }, [nightKey]);

  const settled = state?.key === nightKey ? state : null;
  return {
    rows: settled?.rows ?? [],
    loading: !nightKey || settled === null,
    error,
  };
}

/**
 * Add drivers to the list, skipping anybody already on it.
 *
 * `existing` is what the screen already has, so pasting the whole sheet again
 * after W1 was added to it adds W1 and nothing else. Returns how many went on.
 */
export async function addOpenerRows(
  nightKey: string,
  lines: OpenerLine[],
  existing: OpenerRow[],
  updatedBy: string,
): Promise<number> {
  const seen = new Set(existing.map((row) => row.nameKey));
  const fresh = lines.filter((line) => {
    const key = nameKey(line.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length === 0) return 0;

  // Firestore caps a batch at 500 writes; a morning is never near that, but a
  // bad paste of a whole spreadsheet should still go through.
  for (let start = 0; start < fresh.length; start += 400) {
    const batch = writeBatch(getDb());
    for (const line of fresh.slice(start, start + 400)) {
      batch.set(doc(rowsCollection(nightKey)), {
        wave: line.wave ? normalizeWave(line.wave) ?? line.wave : null,
        fullName: line.name.trim(),
        nameKey: nameKey(line.name),
        van: line.van.trim(),
        route: (line.route ?? "").trim().toUpperCase(),
        notes: (line.notes ?? []).map((note) => note.trim()).filter(Boolean),
        launched: false,
        launchedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy,
      });
    }
    await batch.commit();
  }
  return fresh.length;
}

export async function editOpenerRow(
  nightKey: string,
  rowId: string,
  change: { wave: string | null; fullName: string; van: string; route: string },
  updatedBy: string,
) {
  await updateDoc(doc(rowsCollection(nightKey), rowId), {
    wave: change.wave,
    fullName: change.fullName.trim(),
    nameKey: nameKey(change.fullName),
    van: change.van.trim(),
    route: change.route.trim().toUpperCase(),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * The laptop's heads-up about one driver — "running 10 min late". One per
 * driver; saving replaces it and an empty one takes it off. Kept apart from
 * editOpenerRow so correcting a van never touches it, and the other way round.
 */
export async function setOpenerAlert(
  nightKey: string,
  rowId: string,
  alert: string,
  updatedBy: string,
) {
  await updateDoc(doc(rowsCollection(nightKey), rowId), {
    alert: alert.replace(/\s+/g, " ").trim(),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** Tick a driver off as launched, or bring him back up. */
export async function setLaunched(
  nightKey: string,
  rowId: string,
  launched: boolean,
  updatedBy: string,
) {
  await updateDoc(doc(rowsCollection(nightKey), rowId), {
    launched,
    launchedAt: launched ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** A line pasted by mistake. The sheet asks twice before it calls this. */
export async function removeOpenerRow(nightKey: string, rowId: string) {
  await deleteDoc(doc(rowsCollection(nightKey), rowId));
}

/**
 * Every name off the list at once — the laptop's Clear list, after it asks.
 * The note at the top (cycle times, spare vans) stays.
 */
export async function clearOpenerRows(nightKey: string, rows: OpenerRow[]) {
  for (let start = 0; start < rows.length; start += 400) {
    const batch = writeBatch(getDb());
    for (const row of rows.slice(start, start + 400)) {
      batch.delete(doc(rowsCollection(nightKey), row.id));
    }
    await batch.commit();
  }
}

export async function saveOpening(
  nightKey: string,
  opening: Opening,
  updatedBy: string,
) {
  await setDoc(
    doc(getDb(), COLLECTION, nightKey),
    {
      date: nightKey,
      cycleTimes: opening.cycleTimes.trim(),
      waveTimes: opening.waveTimes
        .map((line) => ({
          wave: line.wave,
          routes: line.routes.trim(),
          time: line.time.trim(),
        }))
        .filter((line) => line.routes || line.time),
      extraVans: opening.extraVans.trim(),
      extraVansAdded: [...new Set(opening.extraVansAdded.map((van) => van.trim()).filter(Boolean))],
      extraVansRemoved: [...new Set(opening.extraVansRemoved.filter(Boolean))],
      updatedAt: serverTimestamp(),
      updatedBy,
    },
    { merge: true },
  );
}
