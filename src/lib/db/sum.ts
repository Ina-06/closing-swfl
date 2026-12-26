"use client";

import { useEffect, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { DEFAULT_SUM, readSum, type SumSection } from "@/lib/sum";

const sumRef = () => doc(getDb(), "settings", "sum");

/** The stand up meeting, live. What it always said when nothing is saved or it cannot be read. */
export function useSum() {
  const [sections, setSections] = useState<SumSection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      listen(
        sumRef(),
        (snapshot) => {
          setSections(readSum(snapshot.data()?.sections) ?? DEFAULT_SUM);
          setError(null);
        },
        (snapshotError) => setError(snapshotError.message),
      ),
    [],
  );
  return {
    sections: sections ?? DEFAULT_SUM,
    loading: sections === null && error === null,
    error,
  };
}

/** Replace the whole meeting. The settings screen is the only writer. */
export async function saveSum(sections: readonly SumSection[], updatedBy: string) {
  await setDoc(sumRef(), { sections, updatedAt: serverTimestamp(), updatedBy });
}
