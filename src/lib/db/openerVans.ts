"use client";

import { useEffect, useRef } from "react";
import { doc, FieldPath, serverTimestamp, writeBatch } from "firebase/firestore";
import { getDb } from "@/lib/firebase/client";
import { rowsCollection } from "@/lib/db/openings";
import { nameKey } from "@/lib/names";
import { TRAINER_WAVE } from "@/lib/waves";
import type { Entry, OpenerRow, RosterEntry } from "@/lib/types";

/**
 * The opener's van, carried onto the closer's sheet.
 *
 * Two halves. A new entry starts with whatever van the opener has against the
 * name right now (openerVanFor), so the closer opens the card on a number
 * already filled in. After that the two sides take turns: when the opener
 * changes the van during the day the entry follows, and when the closer types
 * a different one it stands until the opener changes it again. Last word wins,
 * on either side.
 *
 * What makes that work is `vanSent` on the opener row — the van last copied
 * onto each entry. The entry itself carries nothing extra, so the closer's
 * write rules are unchanged.
 */

/**
 * The van the opener has against this name, or the fallback when the list has
 * no such name (or cannot be read — a one-time stand-in closer cannot).
 */
export function openerVanFor(
  rows: OpenerRow[],
  fullName: string,
  fallback = "",
): string {
  const key = nameKey(fullName);
  const row = key ? rows.find((candidate) => candidate.nameKey === key) : null;
  return row ? row.van : fallback;
}

/**
 * The same, for a roster name: by the opener's spelling of him when dispatch
 * corrected it to the database's, and the van dispatch pulled as the fallback.
 */
export function openerVanForRoster(rows: OpenerRow[], roster: RosterEntry) {
  if (roster.isTrainer) return "";
  return openerVanFor(
    rows,
    roster.openerName || roster.fullName,
    roster.van,
  );
}

/**
 * What one entry needs, or null when it is already in step.
 *
 * - Never copied before: fill an empty van, and leave one the closer already
 *   typed alone. Either way, record that this van has been seen.
 * - Copied before and the opener has changed it since: the entry follows.
 */
export function vanStep(
  row: OpenerRow,
  entry: Entry,
): { write: string | null } | null {
  const sent = row.vanSent[entry.id];
  if (sent === row.van) return null;
  if (sent === undefined) {
    const empty = entry.van.trim() === "";
    return { write: empty && row.van !== "" ? row.van : null };
  }
  return { write: entry.van === row.van ? null : row.van };
}

async function applyStep(
  nightKey: string,
  row: OpenerRow,
  entry: Entry,
  write: string | null,
  updatedBy: string,
) {
  const batch = writeBatch(getDb());
  if (write !== null) {
    batch.update(doc(getDb(), "sessions", nightKey, "entries", entry.id), {
      van: write,
      updatedAt: serverTimestamp(),
      updatedBy,
    });
  }
  batch.update(
    doc(rowsCollection(nightKey), row.id),
    new FieldPath("vanSent", entry.id),
    row.van,
  );
  await batch.commit();
}

/**
 * Keeps tonight's entries in step with the opener's vans, while mounted.
 *
 * Runs on the closer's board and on the opener's — the two screens with the
 * closer's key, which is the key the entry rules let write a van. Several
 * phones doing it at once write the same thing, so nothing races.
 *
 * Second trips are left out: that row is another van, on purpose.
 */
export function useOpenerVanSync({
  nightKey,
  rows,
  entries,
  roster = [],
  uid,
  enabled,
}: {
  nightKey: string | null;
  rows: OpenerRow[];
  entries: Entry[];
  /** Tonight's roster, for the opener's spelling of a corrected name. */
  roster?: readonly RosterEntry[];
  uid: string;
  enabled: boolean;
}) {
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled || !nightKey || rows.length === 0 || entries.length === 0) {
      return;
    }
    const byKey = new Map<string, OpenerRow>();
    for (const row of rows) {
      if (row.nameKey && row.wave !== TRAINER_WAVE) byKey.set(row.nameKey, row);
    }

    for (const entry of entries) {
      // A second trip is another van; a trainer has none of his own.
      if (entry.secondTrip || entry.isTrainer) continue;
      const spelled = roster.find(
        (line) => line.driverId === entry.driverId,
      )?.openerName;
      const row =
        (spelled ? byKey.get(nameKey(spelled)) : undefined) ??
        byKey.get(nameKey(entry.fullName));
      if (!row) continue;
      const step = vanStep(row, entry);
      if (!step) continue;

      const token = `${row.id}|${entry.id}|${row.van}`;
      if (inFlight.current.has(token)) continue;
      inFlight.current.add(token);

      // A refused write keeps its token, so it is not retried on every
      // snapshot; the next change of van makes a new one.
      applyStep(nightKey, row, entry, step.write, uid).then(
        () => inFlight.current.delete(token),
        (error: unknown) =>
          console.warn("Could not carry the opener's van across:", error),
      );
    }
  }, [enabled, nightKey, rows, entries, roster, uid]);
}
