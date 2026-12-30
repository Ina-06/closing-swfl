"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { collection, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { postAuthed } from "@/lib/api";
import { stationNightKey } from "@/lib/constants";
import { listen } from "@/lib/db/listen";
import {
  dvicView,
  readAlertPeople,
  readConnector,
  readDvicVan,
  type AlertPerson,
  type DvicConnector,
  type DvicVan,
  type DvicView,
  type LocalAsk,
} from "@/lib/dvic";
import { getDb } from "@/lib/firebase/client";
import type { Entry, VanRecord } from "@/lib/types";

const TICK_MS = 5_000;

function subscribeTick(onChange: () => void) {
  const timer = setInterval(onChange, TICK_MS);
  window.addEventListener("focus", onChange);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", onChange);
  };
}

/** The clock, a step every five seconds. 0 until the phone has taken over. */
function useNow(): number {
  return useSyncExternalStore(
    subscribeTick,
    () => Math.floor(Date.now() / TICK_MS) * TICK_MS,
    () => 0,
  );
}

/** Whether the check is on. Off until Settings says otherwise, and when it cannot be read. */
export function useDvicOn() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      listen(
        doc(getDb(), "settings", "dvic"),
        (snapshot) => {
          setOn(snapshot.data()?.enabled === true);
          setError(null);
        },
        (refused) => {
          setOn(false);
          setError(refused.message);
        },
      ),
    [],
  );
  return { on: on === true, loading: on === null, error };
}

/** Whether a laptop is reading Cortex. Undefined until known. */
function useConnector(on: boolean) {
  const [connector, setConnector] = useState<DvicConnector | null | undefined>(undefined);
  useEffect(() => {
    if (!on) return;
    return listen(
      doc(getDb(), "dvicMeta", "connector"),
      (snapshot) => setConnector(readConnector(snapshot.data())),
      () => setConnector(null),
    );
  }, [on]);
  return connector;
}

export type DvicCheck = {
  nightKey: string;
  /** What to say about this driver's van, or null for nothing at all. */
  viewOf: (entry: Entry) => DvicView | null;
  /** Ask for the van, once for each form; `again` asks whatever was asked before. */
  ask: (entry: Entry, again?: boolean) => void;
};

/**
 * The Post DVIC of every van tonight, live.
 *
 * Nothing here can hold up the closing: with the check off, the rules not
 * published or no signal, `viewOf` says nothing or "not checked" and the form
 * carries on as it always has.
 */
export function useDvic(
  nightKey: string,
  sessionOpen: boolean,
  lookupVan: (written: string) => VanRecord | null,
): DvicCheck {
  const { on } = useDvicOn();
  const connector = useConnector(on);
  const now = useNow();
  const [vans, setVans] = useState<ReadonlyMap<string, DvicVan> | null>(null);
  const [asks, setAsks] = useState<Record<string, LocalAsk>>({});

  useEffect(() => {
    if (!on) return;
    return listen(
      collection(getDb(), "dvicNights", nightKey, "vans"),
      (snapshot) =>
        setVans(new Map(snapshot.docs.map((one) => [one.id, readDvicVan(one.data(), one.id)]))),
      () => setVans(new Map()),
    );
  }, [on, nightKey]);

  const ready = on && vans !== null && connector !== undefined && now > 0;
  const open = sessionOpen && nightKey === stationNightKey(new Date(now));

  const viewOf = useCallback(
    (entry: Entry): DvicView | null => {
      const written = entry.van.trim();
      if (!ready || entry.isTrainer || !written || entry.vanConfirmed !== written) return null;
      const van = lookupVan(written);
      if (!van) return { state: "notChecked", reason: "noVan", lastNotDone: null };
      return dvicView({
        van: vans.get(van.id) ?? null,
        connector: connector ?? null,
        entryId: entry.id,
        clockOut: entry.status === "clockedOut" ? (entry.clockOut?.toMillis() ?? null) : null,
        ask: asks[`${van.id}:${entry.id}`] ?? null,
        now,
        open,
      });
    },
    [ready, lookupVan, vans, connector, asks, now, open],
  );

  const ask = useCallback(
    (entry: Entry, again = false) => {
      const van = lookupVan(entry.van);
      if (!ready || !open || !van) return;
      const key = `${van.id}:${entry.id}`;
      if (!again && (asks[key] || vans.get(van.id)?.wants[entry.id])) return;
      const mine = { at: Date.now(), failed: false, before: vans.get(van.id)?.askedAt ?? null };
      const note = (next: LocalAsk) => setAsks((was) => ({ ...was, [key]: next }));
      note(mine);
      postAuthed("/api/dvic/want", { night: nightKey, vanId: van.id, entryId: entry.id, again })
        .then((response) => response.json())
        .then(({ queued }: { queued: boolean }) => {
          // Asked for a moment ago already: nothing new is coming to wait for.
          if (!queued) note({ ...mine, before: -1 });
        })
        .catch(() => note({ ...mine, failed: true }));
    },
    [ready, open, lookupVan, asks, vans, nightKey],
  );

  return useMemo(() => ({ nightKey, viewOf, ask }), [nightKey, viewOf, ask]);
}

/** Dispatch's one line about the laptop, or null while there is nothing to say. */
export function useDvicLaptop(): { connector: DvicConnector | null; now: number } | null {
  const { on } = useDvicOn();
  const connector = useConnector(on);
  const now = useNow();
  return on && connector !== undefined && now > 0 ? { connector, now } : null;
}

/* -------------------------------------------------------------- settings */

export async function saveDvicOn(enabled: boolean, updatedBy: string) {
  await setDoc(doc(getDb(), "settings", "dvic"), {
    enabled,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** Who is emailed on which days. The settings screen's alone. */
export function useAlertPeople() {
  const [people, setPeople] = useState<AlertPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      listen(
        doc(getDb(), "dvicAlerts", "schedule"),
        (snapshot) => {
          setPeople(readAlertPeople(snapshot.data()?.people));
          setError(null);
        },
        (refused) => setError(refused.message),
      ),
    [],
  );
  return { people: people ?? [], loading: people === null && error === null, error };
}

export async function saveAlertPeople(people: readonly AlertPerson[], updatedBy: string) {
  await setDoc(doc(getDb(), "dvicAlerts", "schedule"), {
    people,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}
