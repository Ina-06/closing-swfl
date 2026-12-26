"use client";

import { useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { stationNightKey } from "@/lib/constants";
import { nameKey } from "@/lib/names";
import { replacementSpot, swapSpots, type Spot } from "@/lib/swap";
import { normalizeWave, type OpenerLine } from "@/lib/waves";
import type { Opening, OpenerRow, WaveTime } from "@/lib/types";

/**
 * The morning's opener list: who launches in which wave, in which van.
 *
 * `openings/{nightKey}` holds the note at the top (start times, spare vans),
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

/** Waves with a start time only; anything malformed in there was not written by the form. */
function waveTimesOf(raw: unknown): WaveTime[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { wave, time } = item as Record<string, unknown>;
    if (typeof wave !== "string" || !wave || !str(time)) return [];
    return [{ wave, time: str(time) }];
  });
}

const BLANK_OPENING: Opening = {
  waveTimes: [],
  extraVans: "",
  extraVansAdded: [],
  extraVansRemoved: [],
  talkingPoints: "",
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
    task: str(data.task),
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
            waveTimes: waveTimesOf(data.waveTimes),
            extraVans: str(data.extraVans),
            extraVansAdded: strings(data.extraVansAdded),
            extraVansRemoved: strings(data.extraVansRemoved),
            talkingPoints: str(data.talkingPoints),
          },
        });
      },
      () => setState({ key: nightKey, opening: BLANK_OPENING }),
    );
  }, [nightKey]);

  return state?.key === nightKey ? state.opening : null;
}

/** This morning's talking points. Tomorrow's opening is another document, so they clear themselves. */
export async function saveTalkingPoints(nightKey: string, text: string, updatedBy: string) {
  await setDoc(
    doc(getDb(), COLLECTION, nightKey),
    { talkingPoints: text.trim(), updatedAt: serverTimestamp(), updatedBy },
    { merge: true },
  );
}

/** One driver's lines on a past opening, by any spelling of the name. */
export async function readDriverRows(
  nightKey: string,
  names: readonly string[],
): Promise<OpenerRow[]> {
  const keys = [...new Set(names.map(nameKey).filter(Boolean))];
  if (keys.length === 0) return [];
  const snapshot = await getDocs(
    query(rowsCollection(nightKey), where("nameKey", "in", keys.slice(0, 10))),
  );
  return snapshot.docs.map((document) => toRow(document.data(), document.id));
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

/** One past morning's list, read once. */
export async function readOpenerRows(nightKey: string): Promise<OpenerRow[]> {
  const snapshot = await getDocs(rowsCollection(nightKey));
  return snapshot.docs.map((document) => toRow(document.data(), document.id));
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
        task: cleanTask(line.task ?? ""),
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
  change: {
    wave: string | null;
    fullName: string;
    van: string;
    route: string;
    /** Left out when he is not a BUD, so his old task is kept. */
    task?: string;
  },
  updatedBy: string,
) {
  await updateDoc(doc(rowsCollection(nightKey), rowId), {
    wave: change.wave,
    fullName: change.fullName.trim(),
    nameKey: nameKey(change.fullName),
    van: change.van.trim(),
    route: change.route.trim().toUpperCase(),
    ...(change.task === undefined ? {} : { task: cleanTask(change.task) }),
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

function cleanTask(task: string): string {
  return task.replace(/\s+/g, " ").trim();
}

/** A BUD's task, on its own like the alert. An empty one takes it off. */
export async function setOpenerTask(
  nightKey: string,
  rowId: string,
  task: string,
  updatedBy: string,
) {
  await updateDoc(doc(rowsCollection(nightKey), rowId), {
    task: cleanTask(task),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

function spotOf(data: DocumentData): Spot {
  return {
    wave: typeof data.wave === "string" && data.wave ? data.wave : null,
    van: str(data.van),
    route: str(data.route),
    task: str(data.task),
  };
}

/**
 * Two drivers trade spots, or one who is not on the list takes a spot.
 *
 * A transaction, so both halves are saved or neither is, and what they trade
 * is what the list says at that moment rather than what was on this screen.
 * That is also why it needs signal, where a tick does not.
 *
 * Somebody coming in gets a line of his own and the driver he replaces is
 * taken off: reusing the line would hand him the other's faults, and the
 * record of which vans were sent to the closer's sheet for him.
 */
export async function swapOpenerRows(
  nightKey: string,
  first: { id: string; fullName: string },
  second: { id: string; fullName: string } | { newName: string },
  updatedBy: string,
) {
  const rows = rowsCollection(nightKey);
  const stamp = { updatedAt: serverTimestamp(), updatedBy };
  await runTransaction(getDb(), async (transaction) => {
    const firstDoc = await transaction.get(doc(rows, first.id));
    if (!firstDoc.exists()) throw new Error(`${first.fullName} is no longer on the list.`);

    if ("newName" in second) {
      transaction.set(doc(rows), {
        ...replacementSpot(spotOf(firstDoc.data())),
        fullName: second.newName.trim(),
        nameKey: nameKey(second.newName),
        notes: [],
        launched: false,
        launchedAt: null,
        createdAt: serverTimestamp(),
        ...stamp,
      });
      transaction.delete(firstDoc.ref);
      return;
    }

    const secondDoc = await transaction.get(doc(rows, second.id));
    if (!secondDoc.exists()) throw new Error(`${second.fullName} is no longer on the list.`);
    const [forFirst, forSecond] = swapSpots(
      spotOf(firstDoc.data()),
      spotOf(secondDoc.data()),
    );
    transaction.update(firstDoc.ref, { ...forFirst, ...stamp });
    transaction.update(secondDoc.ref, { ...forSecond, ...stamp });
  });
}

/**
 * Two drivers trade vans, or one takes a spare. Nothing else on either line
 * moves. Like a driver swap it is a transaction, and it stops when a van is
 * not what this screen showed: somebody else changed it first.
 */
export async function swapOpenerVans(
  nightKey: string,
  first: { id: string; fullName: string; van: string },
  second: { id: string; fullName: string; van: string } | { spare: string },
  updatedBy: string,
) {
  const rows = rowsCollection(nightKey);
  const stamp = { updatedAt: serverTimestamp(), updatedBy };
  await runTransaction(getDb(), async (transaction) => {
    const onList = "spare" in second ? [first] : [first, second];
    const docs = await Promise.all(onList.map((row) => transaction.get(doc(rows, row.id))));
    docs.forEach((snapshot, index) => {
      const { fullName, van } = onList[index];
      if (!snapshot.exists()) throw new Error(`${fullName} is no longer on the list.`);
      if (str(snapshot.data().van) !== van) {
        throw new Error(`${fullName}’s van was just changed. Check the list and try again.`);
      }
    });
    transaction.update(docs[0].ref, { van: "spare" in second ? second.spare : second.van, ...stamp });
    if (!("spare" in second)) transaction.update(docs[1].ref, { van: first.van, ...stamp });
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
 * The note at the top (start times, spare vans) stays.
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
  opening: Omit<Opening, "talkingPoints">,
  updatedBy: string,
) {
  await setDoc(
    doc(getDb(), COLLECTION, nightKey),
    {
      date: nightKey,
      waveTimes: opening.waveTimes
        .map((line) => ({ wave: line.wave, time: line.time.trim() }))
        .filter((line) => line.time),
      extraVans: opening.extraVans.trim(),
      extraVansAdded: [...new Set(opening.extraVansAdded.map((van) => van.trim()).filter(Boolean))],
      extraVansRemoved: [...new Set(opening.extraVansRemoved.filter(Boolean))],
      updatedAt: serverTimestamp(),
      updatedBy,
    },
    { merge: true },
  );
}
