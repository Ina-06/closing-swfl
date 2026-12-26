"use client";

import { useEffect, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import { DEFAULT_FORM, readForm, type FormBox, type FormLayout } from "@/lib/formBoxes";

function formRef() {
  return doc(getDb(), "settings", "closingForm");
}

/**
 * Every box on the closing form, live.
 *
 * Falls back to the ones the form always had, both before anybody has saved a
 * list and if this one cannot be read — a settings document must never be able
 * to take the closing form down with it.
 */
export function useClosingForm() {
  const [form, setForm] = useState<FormLayout | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      listen(
        formRef(),
        (snapshot) => {
          setForm(readForm(snapshot.data()));
          setError(null);
        },
        (snapshotError) => setError(snapshotError.message),
      ),
    [],
  );

  return {
    form: form ?? DEFAULT_FORM,
    loading: form === null && error === null,
    error,
  };
}

/** Replace the whole form. The settings screen is the only writer. */
export async function saveClosingForm(form: FormLayout, updatedBy: string) {
  const stored = (boxes: FormBox[]) =>
    boxes.map((box) => ({
      id: box.id,
      label: box.label.trim(),
      width: box.width,
      tall: box.tall,
      track: box.track,
    }));
  await setDoc(formRef(), {
    above: stored(form.above),
    boxes: stored(form.below),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}
