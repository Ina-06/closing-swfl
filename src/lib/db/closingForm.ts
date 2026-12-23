"use client";

import { useEffect, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { DEFAULT_BOXES, readBoxes, type FormBox } from "@/lib/formBoxes";

function formRef() {
  return doc(getDb(), "settings", "closingForm");
}

/**
 * The boxes under Van issues, live.
 *
 * Falls back to the three the form always had, both before anybody has saved a
 * list and if this one cannot be read — a settings document must never be able
 * to take the closing form down with it.
 */
export function useFormBoxes() {
  const [boxes, setBoxes] = useState<FormBox[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      listen(
        formRef(),
        (snapshot) => {
          setBoxes(readBoxes(snapshot.data()?.boxes) ?? DEFAULT_BOXES);
          setError(null);
        },
        (snapshotError) => setError(snapshotError.message),
      ),
    [],
  );

  return {
    boxes: boxes ?? DEFAULT_BOXES,
    loading: boxes === null && error === null,
    error,
  };
}

/** Replace the whole list. The settings screen is the only writer. */
export async function saveFormBoxes(boxes: FormBox[], updatedBy: string) {
  await setDoc(formRef(), {
    boxes: boxes.map((box) => ({
      id: box.id,
      label: box.label.trim(),
      width: box.width,
      tall: box.tall,
    })),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}
