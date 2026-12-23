"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type DocumentData,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { nameKey } from "@/lib/names";
import type { DriverNote } from "@/lib/types";

function notesCollection() {
  return collection(getDb(), "driverNotes");
}

function toNote(data: DocumentData, id: string): DriverNote {
  const string = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id,
    driverId: string(data.driverId),
    fullName: string(data.fullName),
    nameKey: string(data.nameKey),
    text: string(data.text),
    givenNight: string(data.givenNight),
  };
}

const NONE: DriverNote[] = [];

/** Every note still waiting, from whatever day, and those given tonight. */
export function useDriverNotes(nightKey: string) {
  const [state, setState] = useState<{ key: string; notes: DriverNote[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      listen(
        query(notesCollection(), where("givenNight", "in", ["", nightKey])),
        (snapshot) => {
          setState({
            key: nightKey,
            notes: snapshot.docs.map((document) => toNote(document.data(), document.id)),
          });
          setError(null);
        },
        (snapshotError) => setError(snapshotError.message),
      ),
    [nightKey],
  );

  return { notes: state?.key === nightKey ? state.notes : NONE, error };
}

/** The opener's one note for a driver: written, changed, or taken back with "". */
export async function saveDriverNote(
  existing: DriverNote | null,
  driver: { driverId: string; fullName: string },
  text: string,
  nightKey: string,
  updatedBy: string,
) {
  const written = text.trim();
  if (existing) {
    const ref = doc(notesCollection(), existing.id);
    if (written === "") await deleteDoc(ref);
    else await updateDoc(ref, { text: written, updatedAt: serverTimestamp(), updatedBy });
  } else if (written !== "") {
    await addDoc(notesCollection(), {
      driverId: driver.driverId,
      fullName: driver.fullName,
      nameKey: nameKey(driver.fullName),
      text: written,
      nightKey,
      givenNight: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy,
    });
  }
}

/** The closer clocked the driver out with this in front of them. */
export async function giveDriverNote(id: string, nightKey: string, updatedBy: string) {
  await updateDoc(doc(notesCollection(), id), {
    givenNight: nightKey,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}
