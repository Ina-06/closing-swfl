import { boxValue } from "@/lib/formBoxes";
import type { Entry } from "@/lib/types";

/**
 * Trackable boxes: ankle boots, ice cleats, what a DA either has or has not.
 *
 * Ticked on seven shifts worked in a row, the box is left off his form for a
 * week and counts as ticked. Then it is asked once: a tick is another week, an
 * X starts the seven again. A box nobody touched says nothing either way.
 *
 * Worked out from the nights themselves each time rather than counted up, so a
 * night corrected or run twice cannot leave a count wrong. The server does it
 * once a day (lib/server/boxStreaks) and the closer reads the answer.
 */
export const STREAK_SHIFTS = 7;
export const HIDDEN_DAYS = 7;

/** "assumed" is a tick the app put in because the box was not on the form. */
export type Answer = boolean | "assumed" | null;

type Answered = Pick<Entry, "assumedChecks"> & Parameters<typeof boxValue>[0];

/** One night's answer over every row he had: an X on any of them is an X. */
export function answerOn(entries: readonly Answered[], boxId: string): Answer {
  const answers = entries.map((entry): Answer => {
    const value = boxValue(entry, boxId);
    return value === true && entry.assumedChecks.includes(boxId) ? "assumed" : value;
  });
  if (answers.includes(false)) return false;
  if (answers.includes(true)) return true;
  return answers.includes("assumed") ? "assumed" : null;
}

function plusDays(nightKey: string, days: number): string {
  const day = new Date(`${nightKey}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** The last night this box stays off his form, or null. Nights oldest first. */
export function hiddenUntil(
  nights: readonly { nightKey: string; answer: Answer }[],
): string | null {
  let streak = 0;
  let proven = false;
  let until: string | null = null;
  for (const { nightKey, answer } of nights) {
    if (answer === "assumed") {
      // Only ever written for a DA who had earned it, however long ago.
      proven = true;
    } else if (answer === false) {
      streak = 0;
      proven = false;
      until = null;
    } else if (answer === true) {
      streak += 1;
      if (proven || streak >= STREAK_SHIFTS) {
        proven = true;
        until = plusDays(nightKey, HIDDEN_DAYS);
      }
    }
  }
  return until;
}

/** By driver, the boxes that are off his form and until when. */
export type HiddenBoxes = Record<string, Record<string, string>>;

export function readHidden(raw: unknown): HiddenBoxes {
  const hidden: HiddenBoxes = {};
  if (!raw || typeof raw !== "object") return hidden;
  for (const [driverId, boxes] of Object.entries(raw)) {
    if (!boxes || typeof boxes !== "object") continue;
    hidden[driverId] = Object.fromEntries(
      Object.entries(boxes).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
    );
  }
  return hidden;
}

/** The trackable boxes left off this driver's form tonight. */
export function hiddenTonight(
  hidden: HiddenBoxes,
  driverId: string,
  tracked: readonly string[],
  nightKey: string,
): string[] {
  const his = hidden[driverId] ?? {};
  return tracked.filter((id) => (his[id] ?? "") >= nightKey);
}
