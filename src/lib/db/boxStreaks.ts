"use client";

import { useEffect, useState } from "react";
import { doc } from "firebase/firestore";
import { readHidden, type HiddenBoxes } from "@/lib/boxStreaks";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";

/** Who has which trackable box off his form. Nobody, when it cannot be read: every box shows. */
export function useHiddenBoxes(): HiddenBoxes {
  const [hidden, setHidden] = useState<HiddenBoxes>({});
  useEffect(
    () =>
      listen(
        doc(getDb(), "boxStreaks", "current"),
        (snapshot) => setHidden(readHidden(snapshot.data()?.hidden)),
        () => setHidden({}),
      ),
    [],
  );
  return hidden;
}
