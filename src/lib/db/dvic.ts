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
import { damageView, readAi, undecided, type DamageView, type DvicAi } from "@/lib/dvicDamage";
import { DEFAULT_DVIC_MODEL, dvicModel } from "@/lib/dvicModels";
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

/** Whether the check and the comparing are on. Off until Settings says otherwise, and when it cannot be read. */
export function useDvicOn() {
  const [on, setOn] = useState<boolean | null>(null);
  const [aiOn, setAiOn] = useState(false);
  const [model, setModel] = useState(DEFAULT_DVIC_MODEL);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      listen(
        doc(getDb(), "settings", "dvic"),
        (snapshot) => {
          const data = snapshot.data();
          setOn(data?.enabled === true);
          setAiOn(data?.enabled === true && data.aiEnabled === true);
          setModel(dvicModel(data?.model)?.id ?? DEFAULT_DVIC_MODEL);
          setError(null);
        },
        (refused) => {
          setOn(false);
          setAiOn(false);
          setError(refused.message);
        },
      ),
    [],
  );
  return { on: on === true, aiOn, model, loading: on === null, error };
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
  /** What comparing its photos found, or null for nothing at all. */
  damageOf: (entry: Entry) => DamageView | null;
  /** Clocked out, with something found that nobody has answered. */
  damageLeft: (entry: Entry) => boolean;
  /** Tonight, and not ended. */
  open: boolean;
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
  const { on, aiOn } = useDvicOn();
  const connector = useConnector(on);
  const now = useNow();
  const [vans, setVans] = useState<ReadonlyMap<string, DvicVan & { ai: Record<string, DvicAi> }> | null>(null);
  const [asks, setAsks] = useState<Record<string, LocalAsk>>({});

  useEffect(() => {
    if (!on) return;
    return listen(
      collection(getDb(), "dvicNights", nightKey, "vans"),
      (snapshot) =>
        setVans(new Map(snapshot.docs.map((one) => [one.id, { ...readDvicVan(one.data(), one.id), ai: readAi(one.data().ai) }]))),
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

  const damageOf = useCallback(
    (entry: Entry): DamageView | null => {
      const dvic = viewOf(entry);
      if (!dvic || (dvic.state === "notChecked" && dvic.reason === "noVan")) return null;
      const van = dvic.state === "done" ? vans?.get(dvic.vanId) : undefined;
      return damageView({ dvic, ai: van?.ai ?? {}, readAt: van?.readAt ?? null, on: aiOn, open, now });
    },
    [viewOf, vans, aiOn, open, now],
  );
  const damageLeft = useCallback(
    (entry: Entry) => entry.status === "clockedOut" && undecided(damageOf(entry)).length > 0,
    [damageOf],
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

  return useMemo(
    () => ({ nightKey, viewOf, damageOf, damageLeft, open, ask }),
    [nightKey, viewOf, damageOf, damageLeft, open, ask],
  );
}

/** Dispatch's one line about the laptop, or null while there is nothing to say. */
export function useDvicLaptop(): { connector: DvicConnector | null; now: number } | null {
  const { on } = useDvicOn();
  const connector = useConnector(on);
  const now = useNow();
  return on && connector !== undefined && now > 0 ? { connector, now } : null;
}

/* -------------------------------------------------------------- settings */

export async function saveDvic(
  change: { enabled?: boolean; aiEnabled?: boolean; model?: string },
  updatedBy: string,
) {
  await setDoc(
    doc(getDb(), "settings", "dvic"),
    { ...change, updatedAt: serverTimestamp(), updatedBy },
    { merge: true },
  );
}

/** Why the last photos were not compared, or "" when they were. */
export function useAiTrouble() {
  const [trouble, setTrouble] = useState("");
  useEffect(
    () =>
      listen(
        doc(getDb(), "dvicMeta", "ai"),
        (snapshot) => {
          const code: unknown = snapshot.data()?.error;
          setTrouble(typeof code === "string" ? code : "");
        },
        () => setTrouble(""),
      ),
    [],
  );
  return trouble;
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
