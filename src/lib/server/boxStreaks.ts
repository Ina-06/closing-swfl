import { FieldValue, type DocumentData } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { answerOn, hiddenUntil, type Answer, type HiddenBoxes } from "@/lib/boxStreaks";
import { allBoxes, readForm } from "@/lib/formBoxes";
import { nightBefore } from "@/lib/lastVans";

/** Long enough for seven shifts at two a week. */
const LOOK_BACK = 35;

/**
 * Which trackable boxes each driver has earned a week without, for tonight.
 *
 * One small document, `boxStreaks/current`, so the closing form reads that and
 * never the weeks behind it. Run by the hourly job, and does the work once a
 * night, or again when the boxes being tracked change in Settings.
 *
 * Server-only: the Admin SDK, not subject to firestore.rules.
 */
export async function updateBoxStreaks(tonight: string): Promise<boolean> {
  const db = getAdminDb();
  const target = db.collection("boxStreaks").doc("current");
  const [form, was] = await Promise.all([
    db.collection("settings").doc("closingForm").get(),
    target.get(),
  ]);
  const boxes = allBoxes(readForm(form.data()))
    .filter((box) => box.track)
    .map((box) => box.id)
    .sort();
  const through = nightBefore(tonight);
  const key = boxes.join(",");
  if (was.exists ? was.data()?.through === through && was.data()?.boxes === key : key === "") {
    return false;
  }

  const hidden: HiddenBoxes = {};
  if (boxes.length > 0) {
    const nights = Array.from({ length: LOOK_BACK }, (_, index) =>
      nightBefore(tonight, LOOK_BACK - index),
    );
    const snapshots = await Promise.all(
      nights.map((night) =>
        db.collection("sessions").doc(night).collection("entries").get(),
      ),
    );
    const answers = new Map<string, Map<string, { nightKey: string; answer: Answer }[]>>();
    snapshots.forEach((snapshot, index) => {
      const byDriver = new Map<string, DocumentData[]>();
      for (const document of snapshot.docs) {
        const data = document.data();
        if (typeof data.driverId !== "string" || !data.driverId) continue;
        byDriver.set(data.driverId, [...(byDriver.get(data.driverId) ?? []), data]);
      }
      for (const [driverId, rows] of byDriver) {
        const his = answers.get(driverId) ?? new Map();
        answers.set(driverId, his);
        const entries = rows.map((row) => ({
          ...row,
          assumedChecks: Array.isArray(row.assumedChecks) ? row.assumedChecks : [],
        }));
        for (const box of boxes) {
          his.set(box, [
            ...(his.get(box) ?? []),
            { nightKey: nights[index], answer: answerOn(entries, box) },
          ]);
        }
      }
    });
    for (const [driverId, his] of answers) {
      for (const [box, list] of his) {
        const until = hiddenUntil(list);
        if (until && until >= tonight) (hidden[driverId] ??= {})[box] = until;
      }
    }
  }

  await target.set({ through, boxes: key, hidden, updatedAt: FieldValue.serverTimestamp() });
  return true;
}
