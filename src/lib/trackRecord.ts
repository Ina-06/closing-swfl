import { nameKey } from "@/lib/names";
import { openedAndLeft } from "@/lib/openedForms";
import type { Entry, OpenerRow, TimeEdit } from "@/lib/types";

/** Days a DA actually worked that the track record goes back over. */
export const RECORD_DAYS = 3;
/** How far back to look for them: a fortnight off still finds the last three. */
export const RECORD_LOOKBACK = 21;

export type WorkedDay = {
  nightKey: string;
  /** His rows that night, the second trip after the first. */
  entries: Entry[];
  /** What the opening had under his name: "⏰DVIC 82 sec", "📉 Performance". */
  faults: string[];
  /** What HR wrote about his hours. */
  timeEdits: string[];
};

/** A day he worked, or null when nothing says he did. */
export function workedDay(
  nightKey: string,
  entries: readonly Entry[],
  rows: readonly Pick<OpenerRow, "notes" | "launched">[],
): WorkedDay | null {
  const his = entries.filter((entry) => !openedAndLeft(entry)).sort((a, b) => a.seq - b.seq);
  if (his.length === 0 && !rows.some((row) => row.launched)) return null;
  return {
    nightKey,
    entries: his,
    faults: [...new Set(rows.flatMap((row) => row.notes))],
    timeEdits: [],
  };
}

/**
 * HR's edits put on the day he was told: the one they were written on, or the
 * next one he worked. One written since his last day is tonight's, not a past one's.
 */
export function withTimeEdits(
  days: readonly WorkedDay[],
  edits: readonly Pick<TimeEdit, "nightKey" | "text">[],
): WorkedDay[] {
  return days.map((day, index) => {
    const before = days[index + 1]?.nightKey;
    return {
      ...day,
      timeEdits: edits
        .filter(
          (edit) =>
            edit.nightKey === day.nightKey ||
            (before !== undefined && edit.nightKey > before && edit.nightKey < day.nightKey),
        )
        .map((edit) => edit.text.trim()),
    };
  });
}

/** The opening's words about his DVIC, whichever spelling of his name it used. */
export function dvicNotes(
  rows: readonly Pick<OpenerRow, "nameKey" | "notes">[],
  names: readonly string[],
): string[] {
  const keys = new Set(names.map(nameKey).filter(Boolean));
  return onlyDvic(rows.filter((row) => keys.has(row.nameKey)).flatMap((row) => row.notes));
}

export function onlyDvic(notes: readonly string[]): string[] {
  return [...new Set(notes.filter((note) => /dvic/i.test(note)))];
}
