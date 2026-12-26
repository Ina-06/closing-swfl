"use client";

import { useEffect, useMemo, useState } from "react";
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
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
import { tidyCode } from "@/lib/repairs";
import type { DealershipVisit, VanRecord } from "@/lib/types";

/**
 *   dealershipVisits/{id}            one van's trip to a workshop, open until
 *                                    `inAt` is filled in, then kept.
 *   dealershipSettings/workshops     `names`: the form's dropdown. `codes`:
 *                                    what each is written as on a job. A
 *                                    name in `codes` and not in `names` is a
 *                                    person: given jobs, never sent a van.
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

export type Workshop = { name: string; /** "EC", or "" until it has one. */ code: string };

/**
 * The workshops to pick from, A to Z, and what each is written as on a job.
 * `people` are the ones jobs go to by their initials: no van is sent to them.
 */
export function useWorkshops() {
  const [all, setAll] = useState<{ list: Workshop[]; people: Workshop[] } | null>(null);
  useEffect(
    () =>
      listen(
        workshops(),
        (snapshot) => {
          const saved: unknown = snapshot.data()?.names;
          const codes = snapshot.data()?.codes ?? {};
          const names = (Array.isArray(saved) ? saved : []).filter(
            (name): name is string => typeof name === "string" && name !== "",
          );
          const withCodes = (some: readonly string[]) =>
            [...some]
              .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
              .map((name) => ({
                name,
                code: typeof codes[name] === "string" ? tidyCode(codes[name]) : "",
              }));
          setAll({
            list: withCodes(names),
            people: withCodes(Object.keys(codes).filter((name) => !names.includes(name))),
          });
        },
        () => setAll({ list: [], people: [] }),
      ),
    [],
  );
  return useMemo(() => {
    const { list, people } = all ?? { list: [], people: [] };
    return {
      list,
      people,
      names: list.map((workshop) => workshop.name),
      codes: [...list, ...people].map((each) => each.code).filter(Boolean),
      loading: all === null,
    };
  }, [all]);
}

export async function addWorkshop(name: string, code: string, updatedBy: string) {
  const tidied = tidy(name, WORKSHOP_MAX);
  await setDoc(
    workshops(),
    {
      names: arrayUnion(tidied),
      codes: { [tidied]: tidyCode(code) },
      updatedAt: serverTimestamp(),
      updatedBy,
    },
    { merge: true },
  );
}

/** Somebody jobs are given to by their initials. Removed like a workshop is. */
export async function addPerson(name: string, code: string, updatedBy: string) {
  const tidied = tidy(name, WORKSHOP_MAX);
  await setDoc(
    workshops(),
    {
      // Not one of the workshops, and the list has to be there for the rules.
      names: arrayRemove(tidied),
      codes: { [tidied]: tidyCode(code) },
      updatedAt: serverTimestamp(),
      updatedBy,
    },
    { merge: true },
  );
}

export async function setWorkshopCode(name: string, code: string, updatedBy: string) {
  await setDoc(
    workshops(),
    { codes: { [name]: tidyCode(code) }, updatedAt: serverTimestamp(), updatedBy },
    { merge: true },
  );
}

export async function removeWorkshop(name: string, updatedBy: string) {
  await setDoc(
    workshops(),
    {
      names: arrayRemove(name),
      codes: { [name]: deleteField() },
      updatedAt: serverTimestamp(),
      updatedBy,
    },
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
