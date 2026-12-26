"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { byWritten, withOldEdits } from "@/lib/timeEdits";
import type { Session, TimeEdit } from "@/lib/types";

const COLLECTION = "timeEdits";

function editsCollection() {
  return collection(getDb(), COLLECTION);
}

function toEdit(data: DocumentData, id: string): TimeEdit {
  const string = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id,
    driverId: string(data.driverId),
    fullName: string(data.fullName),
    text: string(data.text),
    nightKey: string(data.nightKey),
    // One this device wrote a moment ago has no server time yet: it is newest.
    writtenAt: data.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER,
    submitted: data.submitted === true,
    submittedBy:
      data.submittedBy === "hr" || data.submittedBy === "closer"
        ? data.submittedBy
        : "",
    submittedNight: string(data.submittedNight),
  };
}

/** One query, live. `key` names it, so a new night starts from nothing. */
function useEditQuery(key: string | null, build: () => Query) {
  const [state, setState] = useState<{ key: string; edits: TimeEdit[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    return listen(
      build(),
      (snapshot) => {
        setState({
          key,
          edits: snapshot.docs.map((document) => toEdit(document.data(), document.id)),
        });
        setError(null);
      },
      (snapshotError) => {
        setState({ key, edits: [] });
        setError(snapshotError.message);
      },
    );
    // `build` is written inline by the two hooks below and reads only `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const settled = state?.key === key ? state : null;
  return { edits: settled?.edits ?? NONE, loading: !key || !settled, error };
}

const NONE: TimeEdit[] = [];

/**
 * Every edit still open, from whatever night, and those submitted tonight.
 *
 * An open edit carries "" as the night it was submitted, so both are one
 * question about one field and need no index.
 */
export function useTimeEdits(nightKey: string | null, session: Session | null) {
  const { edits, loading, error } = useEditQuery(nightKey, () =>
    query(editsCollection(), where("submittedNight", "in", ["", nightKey])),
  );
  const all = useMemo(() => withOldEdits(edits, session), [edits, session]);
  return { edits: all, loading, error };
}

/** Submitted on or after this night, for HR to see who marked what. */
export function useSubmittedSince(since: string | null) {
  return useEditQuery(since, () =>
    query(editsCollection(), where("submittedNight", ">=", since)),
  );
}

/** Every edit one driver has had, submitted or not, oldest first. Read once. */
export async function readDriverEdits(driverId: string): Promise<TimeEdit[]> {
  const snapshot = await getDocs(query(editsCollection(), where("driverId", "==", driverId)));
  return snapshot.docs.map((document) => toEdit(document.data(), document.id)).sort(byWritten);
}

function newEdit(
  driver: { driverId: string; fullName: string },
  text: string,
  nightKey: string,
  updatedBy: string,
) {
  return {
    driverId: driver.driverId,
    fullName: driver.fullName,
    text,
    nightKey,
    submitted: false,
    submittedBy: "",
    submittedNight: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy,
  };
}

/** HR only, like changing or removing one — firestore.rules says so. */
export async function addTimeEdit(
  driver: { driverId: string; fullName: string },
  text: string,
  nightKey: string,
  updatedBy: string,
) {
  await addDoc(editsCollection(), newEdit(driver, text, nightKey, updatedBy));
}

export async function changeTimeEdit(id: string, text: string, updatedBy: string) {
  await updateDoc(doc(editsCollection(), id), {
    text,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

export async function removeTimeEdit(id: string) {
  await deleteDoc(doc(editsCollection(), id));
}

/** Mark one submitted, or take that back. HR or the closer. */
export async function setTimeEditSubmitted(
  id: string,
  submitted: boolean,
  by: "hr" | "closer",
  nightKey: string,
  updatedBy: string,
) {
  await updateDoc(doc(editsCollection(), id), {
    submitted,
    submittedBy: submitted ? by : "",
    submittedNight: submitted ? nightKey : "",
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * Turn the edits typed onto tonight's session before the change into records.
 *
 * The record's id is worked out from the edit, and the session loses the text
 * in the same batch, so two HR screens doing this at once still make one.
 */
export async function adoptOldEdits(old: readonly TimeEdit[], updatedBy: string) {
  if (old.length === 0) return;
  const batch = writeBatch(getDb());
  for (const edit of old) {
    let hash = 0;
    for (const char of edit.text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    batch.set(
      doc(editsCollection(), `${edit.nightKey}-${edit.driverId}-${hash.toString(36)}`),
      newEdit(edit, edit.text, edit.nightKey, updatedBy),
    );
    batch.update(doc(getDb(), "sessions", edit.nightKey), {
      [`timeEdits.${edit.driverId}`]: deleteField(),
      updatedAt: serverTimestamp(),
      updatedBy,
    });
  }
  await batch.commit();
}
