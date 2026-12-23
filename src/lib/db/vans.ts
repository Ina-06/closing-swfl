"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import type { DocumentData } from "firebase/firestore";
import { getDb } from "@/lib/firebase/client";
import { vanKey, vanNumber } from "@/lib/vans";
import { isRegistrationDate } from "@/lib/registration";
import { VAN_SPEC_MAX, vanSpecs, type VanSpecKey } from "@/lib/vanSpecs";
import type { ImportKey } from "@/lib/vanImport";
import type { RegistrationDoc, VanRecord } from "@/lib/types";

/**
 * The station's vans database: van number, vendor, VIN, vendor number and
 * registration expiry.
 *
 * Top-level and permanent — a van is in it until somebody removes it on
 * purpose. Written from the Repairs login only; read by the repairs board,
 * where every job card looks its van up here.
 */

const COLLECTION = "vans";

function vansCollection() {
  return collection(getDb(), COLLECTION);
}

function toVan(data: DocumentData, id: string): VanRecord {
  const string = (value: unknown) => (typeof value === "string" ? value : "");
  const van = string(data.van);

  return {
    id,
    van,
    vendor: string(data.vendor),
    vin: string(data.vin),
    vendorNumber: string(data.vendorNumber),
    plate: string(data.plate),
    make: string(data.make),
    model: string(data.model),
    ...vanSpecs((key) => string(data[key]).trim()),
    note: string(data.note).trim(),
    registrationExpires: isRegistrationDate(string(data.registrationExpires))
      ? string(data.registrationExpires)
      : "",
    // Recomputed rather than trusted, so a change to what counts as the same
    // van applies to every van already in the database.
    key: vanKey(van),
    // Only an explicit false is a returned van — see VanRecord.active.
    active: data.active !== false,
    issue: data.active !== false ? string(data.issue).trim() : "",
    qrPath: typeof data.qrPath === "string" && data.qrPath ? data.qrPath : null,
    qrText: typeof data.qrText === "string" && data.qrText ? data.qrText : null,
    qrUpdatedAt: data.qrUpdatedAt ?? null,
    registrationDocs: toRegistrationDocs(data.registrationDocs),
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
    updatedBy: string(data.updatedBy),
  };
}

/** The registration documents, keeping only entries that are whole. */
function toRegistrationDocs(value: unknown): RegistrationDoc[] {
  if (!Array.isArray(value)) return [];
  const string = (input: unknown) => (typeof input === "string" ? input : "");
  return value.flatMap((entry): RegistrationDoc[] => {
    if (!entry || typeof entry !== "object") return [];
    const data = entry as DocumentData;
    if (!string(data.id) || !string(data.storagePath)) return [];
    return [
      {
        id: string(data.id),
        type: "registration",
        storagePath: string(data.storagePath),
        contentType: string(data.contentType),
        fileName: string(data.fileName),
        uploadedAt: data.uploadedAt ?? null,
        uploadedBy: string(data.uploadedBy),
        active: data.active === true,
      },
    ];
  });
}

/** Natural order, so BR.7 comes before BR.214. */
function byVan(a: VanRecord, b: VanRecord): number {
  return a.van.localeCompare(b.van, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** The whole database, live. A station has tens of vans, so all of it. */
export function useVans() {
  const [vans, setVans] = useState<VanRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return listen(
      vansCollection(),
      (snapshot) => {
        setVans(
          snapshot.docs
            .map((document) => toVan(document.data(), document.id))
            .sort(byVan),
        );
        setError(null);
      },
      (snapshotError) => {
        setVans([]);
        setError(snapshotError.message);
      },
    );
  }, []);

  /**
   * Each van by its key, for the job cards. The first one wins if a van is in
   * twice — the database tab says so when it is.
   */
  const byKey = useMemo(() => {
    const map = new Map<string, VanRecord>();
    for (const van of vans ?? []) {
      if (van.key && !map.has(van.key)) map.set(van.key, van);
    }
    return map;
  }, [vans]);

  /** Each van by its number alone, for a job written "112" — see findVan. */
  const byNumber = useMemo(() => {
    const map = new Map<string, VanRecord[]>();
    for (const van of vans ?? []) {
      const number = vanNumber(van.key);
      if (!number) continue;
      map.set(number, [...(map.get(number) ?? []), van]);
    }
    return map;
  }, [vans]);

  return { vans: vans ?? [], byKey, byNumber, loading: vans === null, error };
}

/** What a van is written as: its columns and its details, trimmed. */
export type VanFields = Pick<
  VanRecord,
  | "van" | "vendor" | "make" | "model" | "plate" | "vin" | "vendorNumber" | "registrationExpires"
  | VanSpecKey
>;

function clean(fields: VanFields) {
  const tidy = (value: string) => value.trim().replace(/\s+/g, " ");
  const van = tidy(fields.van);
  if (!van) throw new Error("It needs a van number.");
  const registrationExpires = fields.registrationExpires.trim();
  if (registrationExpires && !isRegistrationDate(registrationExpires)) {
    throw new Error("That registration date is not a real date.");
  }
  return {
    van,
    vendor: tidy(fields.vendor),
    make: tidy(fields.make),
    model: tidy(fields.model),
    // A plate is read out in capitals, one space at most between its parts.
    plate: tidy(fields.plate).toUpperCase(),
    // A VIN has no spaces in it and is always read out in capitals.
    vin: fields.vin.replace(/\s+/g, "").toUpperCase(),
    vendorNumber: tidy(fields.vendorNumber),
    ...vanSpecs((key) => tidy(fields[key]).slice(0, VAN_SPEC_MAX)),
    registrationExpires,
    key: vanKey(van),
  };
}

export async function addVan(fields: VanFields, updatedBy: string) {
  await addDoc(vansCollection(), {
    ...clean(fields),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * With us (Yes), with us but not to be given out (Yes, issue), or returned
 * (No). Set in the Repairs login's Edit form.
 */
export type VanStatus = { active: boolean; issue: string };

/** Yes, "Yes, (issue)" or No, for a van. */
export function vanStatusOf(van: Pick<VanRecord, "active" | "issue">): "yes" | "issue" | "no" {
  if (!van.active) return "no";
  return van.issue ? "issue" : "yes";
}

/**
 * The filters over a van list. Yes & issue is every van still with us; PM/Recall
 * is every van with a note, whatever its status.
 */
export type StatusFilter = "all" | "yes" | "yesIssue" | "issue" | "no" | "pm";

export function matchesStatus(
  van: Pick<VanRecord, "active" | "issue" | "note">,
  filter: StatusFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "yesIssue":
      return van.active;
    case "pm":
      return van.note !== "";
    default:
      return vanStatusOf(van) === filter;
  }
}

export const STATUS_FILTERS: readonly StatusFilter[] = ["all", "yesIssue", "yes", "issue", "no", "pm"];

/** How many vans each filter would show. */
export function statusCounts(
  vans: readonly Pick<VanRecord, "active" | "issue" | "note">[],
): Record<StatusFilter, number> {
  const counts = { all: 0, yes: 0, yesIssue: 0, issue: 0, no: 0, pm: 0 } as Record<StatusFilter, number>;
  for (const van of vans) {
    for (const filter of STATUS_FILTERS) if (matchesStatus(van, filter)) counts[filter] += 1;
  }
  return counts;
}

/** A van the opener may hand out: with us and nothing wrong with it. */
export function vanAssignable(van: Pick<VanRecord, "active" | "issue">): boolean {
  return vanStatusOf(van) === "yes";
}

export async function editVan(
  id: string,
  fields: VanFields,
  updatedBy: string,
  status?: VanStatus,
) {
  await updateDoc(doc(vansCollection(), id), {
    ...clean(fields),
    ...(status
      ? {
          active: status.active,
          issue: status.active ? status.issue.trim().replace(/\s+/g, " ") : "",
        }
      : {}),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** Only Yes / Yes, (van issue) / No — the Status tab's one edit. */
export async function setVanStatus(id: string, status: VanStatus, updatedBy: string) {
  const issue = status.active ? status.issue.trim().replace(/\s+/g, " ") : "";
  await updateDoc(doc(vansCollection(), id), {
    active: status.active,
    issue,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * The van's PM / recall note, alone — the one thing the closer may write to a
 * van. "" clears it, which takes the van out of PM/Recall.
 */
export async function setVanNote(id: string, note: string, updatedBy: string) {
  await updateDoc(doc(vansCollection(), id), {
    note: note.trim().replace(/\s+/g, " ").slice(0, 300),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/** One van's changes from Import from Excel: only the details named. */
export type VanImportChange = { id: string; values: Partial<Record<ImportKey, string>> };

/**
 * Import from Excel, written. Only the details given are touched, so nothing
 * else on a van can change with them. In one batch, so it all saves or none of
 * it does; a station has nowhere near the 500 vans a batch can hold, and past
 * that it goes in several.
 */
export async function importVanDetails(changes: readonly VanImportChange[], updatedBy: string) {
  for (let at = 0; at < changes.length; at += 500) {
    const batch = writeBatch(getDb());
    for (const { id, values } of changes.slice(at, at + 500)) {
      batch.update(doc(vansCollection(), id), { ...values, updatedAt: serverTimestamp(), updatedBy });
    }
    await batch.commit();
  }
}

export async function removeVan(id: string) {
  await deleteDoc(doc(vansCollection(), id));
}
