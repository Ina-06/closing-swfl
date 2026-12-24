"use client";

import { useEffect, useState } from "react";
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { PO_MAX, WORKSHOP_MAX } from "@/lib/dealership";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import type { DealershipVisit, VanRecord } from "@/lib/types";

/**
 *   dealershipVisits/{id}            one van's trip to a workshop, open until
 *                                    `inAt` is filled in, then kept.
 *   dealershipSettings/workshops     `names`: the form's dropdown.
 *
 * Sending a van out and bringing it back write the visit and the van together,
 * so a van is never away with nothing saying where. See lib/dealership.ts.
 */

const visits = () => collection(getDb(), "dealershipVisits");
const workshops = () => doc(getDb(), "dealershipSettings", "workshops");
const van = (id: string) => doc(getDb(), "vans", id);

const tidy = (text: string, max: number) => text.trim().replace(/\s+/g, " ").slice(0, max);

function toVisit(data: DocumentData, id: string): DealershipVisit {
  const string = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id,
    vanId: string(data.vanId),
    van: string(data.van),
    workshop: string(data.workshop),
    po: string(data.po),
    issue: string(data.issue),
    outAt: data.outAt ?? null,
    inAt: data.inAt ?? null,
    resolved: typeof data.resolved === "boolean" ? data.resolved : null,
  };
}

/** Every visit there has been. A few a month, so all of them. */
export function useDealershipVisits() {
  const [state, setState] = useState<DealershipVisit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      listen(
        visits(),
        (snapshot) => {
          setState(snapshot.docs.map((document) => toVisit(document.data(), document.id)));
          setError(null);
        },
        (snapshotError) => {
          setState([]);
          setError(snapshotError.message);
        },
      ),
    [],
  );
  return { visits: state ?? [], loading: state === null, error };
}

/** The workshops to pick from, A to Z. */
export function useWorkshops() {
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(
    () =>
      listen(
        workshops(),
        (snapshot) => {
          const saved: unknown = snapshot.data()?.names;
          setNames(
            (Array.isArray(saved) ? saved : [])
              .filter((name): name is string => typeof name === "string" && name !== "")
              .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
          );
        },
        () => setNames([]),
      ),
    [],
  );
  return { names: names ?? [], loading: names === null };
}

export async function addWorkshop(name: string, updatedBy: string) {
  await setDoc(
    workshops(),
    { names: arrayUnion(tidy(name, WORKSHOP_MAX)), updatedAt: serverTimestamp(), updatedBy },
    { merge: true },
  );
}

export async function removeWorkshop(name: string, updatedBy: string) {
  await setDoc(
    workshops(),
    { names: arrayRemove(name), updatedAt: serverTimestamp(), updatedBy },
    { merge: true },
  );
}

export type VisitDraft = { workshop: string; po: string; outAt: Date };

function visitFields({ workshop, po, outAt }: VisitDraft) {
  return {
    workshop: tidy(workshop, WORKSHOP_MAX),
    po: tidy(po, PO_MAX),
    outAt: Timestamp.fromDate(outAt),
  };
}

/** The van leaves. Its status is not touched. */
export async function sendToDealership(record: VanRecord, draft: VisitDraft, updatedBy: string) {
  const visit = doc(visits());
  const stamp = { updatedAt: serverTimestamp(), updatedBy };
  const batch = writeBatch(getDb());
  batch.set(visit, {
    ...visitFields(draft),
    vanId: record.id,
    van: record.van,
    issue: record.issue,
    inAt: null,
    resolved: null,
    createdAt: serverTimestamp(),
    ...stamp,
  });
  batch.update(van(record.id), { dealership: visit.id, ...stamp });
  await batch.commit();
}

/**
 * The van is back. `resolved` is null when it had no issue to ask about; true
 * takes the issue off the van, and the visit keeps what it was.
 */
export async function bringBack(
  visit: DealershipVisit,
  /** The van as it is now, or null when it has since been removed. */
  record: VanRecord | null,
  draft: { inAt: Date; po: string; resolved: boolean | null },
  updatedBy: string,
) {
  const stamp = { updatedAt: serverTimestamp(), updatedBy };
  const batch = writeBatch(getDb());
  batch.update(doc(visits(), visit.id), {
    inAt: Timestamp.fromDate(draft.inAt),
    po: tidy(draft.po, PO_MAX),
    // As it reads now: somebody may have added to it while the van was away.
    issue: record?.issue || visit.issue,
    resolved: draft.resolved,
    ...stamp,
  });
  if (record && record.dealership === visit.id) {
    batch.update(van(record.id), {
      dealership: "",
      ...(draft.resolved ? { issue: "" } : {}),
      ...stamp,
    });
  }
  await batch.commit();
}

/** A correction, or the PO number once there is one. */
export async function editVisit(
  id: string,
  draft: VisitDraft & { inAt: Date | null },
  updatedBy: string,
) {
  await updateDoc(doc(visits(), id), {
    ...visitFields(draft),
    inAt: draft.inAt ? Timestamp.fromDate(draft.inAt) : null,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** The wrong van was sent: as if it never was. Open visits only. */
export async function removeVisit(
  visit: DealershipVisit,
  record: VanRecord | null,
  updatedBy: string,
) {
  const batch = writeBatch(getDb());
  batch.delete(doc(visits(), visit.id));
  if (record && record.dealership === visit.id) {
    batch.update(van(record.id), { dealership: "", updatedAt: serverTimestamp(), updatedBy });
  }
  await batch.commit();
}
