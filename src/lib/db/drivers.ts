"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { nameKey } from "@/lib/names";
import { SCORECARDS, type Scorecard } from "@/lib/constants";
import { fileCard, type WeekCard } from "@/lib/scorecards";
import type { Driver } from "@/lib/types";

const SCORECARD_VALUES = new Set<string>(SCORECARDS.map((tier) => tier.value));

const COLLECTION = "drivers";

function readCards(raw: unknown): WeekCard[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((card) =>
    SCORECARD_VALUES.has(card?.value)
      ? [{ week: typeof card.week === "number" ? card.week : null, value: card.value }]
      : [],
  );
}

function driversQuery() {
  return query(collection(getDb(), COLLECTION), orderBy("fullName"));
}

/**
 * The whole roster, live.
 *
 * A station has tens of drivers, not thousands, so we hold all of them and do
 * matching in memory. That keeps the paste box instant and works offline once
 * Phase 9 turns on persistence.
 */
export function useDrivers() {
  const [drivers, setDrivers] = useState<Driver[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return listen(
      driversQuery(),
      (snapshot) => {
        setDrivers(
          snapshot.docs.map((document) => {
            const data = document.data();
            const fullName = typeof data.fullName === "string" ? data.fullName : "";
            return {
              id: document.id,
              fullName,
              nameKey:
                typeof data.nameKey === "string" ? data.nameKey : nameKey(fullName),
              scorecard: SCORECARD_VALUES.has(data.scorecard)
                ? (data.scorecard as Scorecard)
                : null,
              scorecards: readCards(data.scorecards),
              createdAt: data.createdAt ?? null,
            };
          }),
        );
        setError(null);
      },
      (snapshotError) => setError(snapshotError.message),
    );
  }, []);

  return { drivers, error, loading: drivers === null };
}

/**
 * A new driver is a name and nothing else. His scorecard is set afterwards,
 * from the database page, once there is one to set.
 *
 * BUD, TRN and RES describe a night rather than a person, so they live on the
 * session roster where they are set — not here.
 */
export async function addDriver(fullName: string): Promise<string> {
  const trimmed = fullName.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error("A driver needs a name.");

  // One record per name. Pressing Add twice, or a roster saved before the
  // first add had come back, used to make two — and the same man then sat on
  // the night under two ids, once entered and once still dashed.
  try {
    const same = await getDocs(
      query(
        collection(getDb(), COLLECTION),
        where("nameKey", "==", nameKey(trimmed)),
        limit(1),
      ),
    );
    if (!same.empty) return same.docs[0].id;
  } catch {
    // Offline: fall through and add; a duplicate is better than no driver.
  }

  const created = await addDoc(collection(getDb(), COLLECTION), {
    fullName: trimmed,
    nameKey: nameKey(trimmed),
    createdAt: serverTimestamp(),
  });

  return created.id;
}

export async function renameDriver(id: string, fullName: string) {
  const trimmed = fullName.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error("A driver needs a name.");

  // Sheets already written keep the name they were written with — the session
  // roster and every entry carry their own copy. This only affects nights from
  // here on.
  await updateDoc(doc(getDb(), COLLECTION, id), {
    fullName: trimmed,
    nameKey: nameKey(trimmed),
  });
}

/**
 * Set his last scorecard tier, or clear it with null.
 *
 * Dispatcher only, like renaming — the rules already give them every field on
 * a driver and nobody else any. Read live by the closer's phone off this
 * record, so the bubble on tonight's sheet changes the moment this does.
 */
export async function setScorecard(id: string, scorecard: Scorecard | null) {
  await updateDoc(doc(getDb(), COLLECTION, id), { scorecard });
}

/**
 * Remove a driver from the database for good.
 *
 * Safe precisely because names are denormalised: past sessions and their
 * entries hold their own copy of the full name, so a closed sheet reads
 * exactly the same after the driver is gone. Sessions themselves are still
 * never deletable.
 */
export async function deleteDriver(id: string) {
  await deleteDoc(doc(getDb(), COLLECTION, id));
}


/**
 * Which week the scorecards on the driver database are for.
 *
 * One number for the whole database, not one per driver: the cards come out
 * together, so the dispatcher sets the week once at the top of the page and
 * every bubble on the closer's phone says which week it is from.
 */
function weekRef() {
  return doc(getDb(), "scorecardMeta", "current");
}

export function useScorecardWeek() {
  const [week, setWeek] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return listen(
      weekRef(),
      (snapshot) => {
        const value = snapshot.data()?.week;
        setWeek(
          typeof value === "number" && Number.isInteger(value) && value > 0
            ? value
            : null,
        );
        setLoading(false);
        setError(null);
      },
      (snapshotError) => {
        setLoading(false);
        setError(snapshotError.message);
      },
    );
  }, []);

  return { week, loading, error };
}

/**
 * Start a scorecard week. Dispatcher only.
 *
 * Everybody's card is filed under the week it was for and cleared for the new
 * one. With no cards in yet there is nothing to file, so a week typed wrong is
 * put right by starting the right one.
 *
 * All in one batch, or a card could be cleared and never filed.
 */
export async function startScorecardWeek(
  week: number,
  was: number | null,
  drivers: readonly Driver[],
  updatedBy: string,
) {
  const batch = writeBatch(getDb());
  for (const driver of drivers.filter((each) => each.scorecard).slice(0, 499)) {
    batch.update(doc(getDb(), COLLECTION, driver.id), {
      scorecard: null,
      scorecards: fileCard(driver, was),
    });
  }
  batch.set(weekRef(), { week, updatedAt: serverTimestamp(), updatedBy }, { merge: true });
  await batch.commit();
}
