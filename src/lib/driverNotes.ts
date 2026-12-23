import { nameKey } from "@/lib/names";
import { joinNotes } from "@/lib/notes";
import type { DriverNote, Entry, Session } from "@/lib/types";

/**
 * The opener's notes for a driver's next shift.
 *
 * Written in the morning about whoever had a van last, and shown at closing
 * the next time that driver is on, tomorrow or in four days. It is a record of
 * its own because that night does not exist yet. Clocking the driver out is
 * what finishes it: the closer had it in front of them at the van.
 *
 * On the closer's screens it is simply part of the driver's note, so the card,
 * the sheet and the note editor all have it without knowing where it is from.
 */

type Who = { driverId: string; fullName: string };

function isFor(note: DriverNote, who: Who): boolean {
  return note.driverId !== ""
    ? note.driverId === who.driverId
    : note.nameKey === nameKey(who.fullName);
}

/** The note still waiting for a driver, or null. */
export function waitingNote(notes: readonly DriverNote[], who: Who): DriverNote | null {
  return notes.find((note) => note.givenNight === "" && isFor(note, who)) ?? null;
}

/** What is there already, and any of these it does not say yet. */
function withNotes(existing: string, notes: readonly DriverNote[]): string {
  return joinNotes(
    existing,
    ...notes.map((note) => note.text).filter((text) => !existing.includes(text.trim())),
  );
}

/** A row with the notes for its driver on it. */
export function entryWithNotes(entry: Entry, notes: readonly DriverNote[]): Entry {
  // A second trip is the same evening: the first row has it.
  if (entry.secondTrip) return entry;
  const his = notes.filter(
    (note) =>
      isFor(note, entry) &&
      // Clocked out without the closer, he was never told: it waits for next time.
      (note.givenNight !== "" || entry.status !== "clockedOut"),
  );
  const text = withNotes(entry.notes, his);
  return text === entry.notes ? entry : { ...entry, notes: text };
}

/** The same for the names on the roster who have no row yet. */
export function sessionWithNotes(session: Session, notes: readonly DriverNote[]): Session {
  const rosterNotes = { ...session.rosterNotes };
  for (const row of session.roster) {
    const his = notes.filter((note) => isFor(note, row));
    if (his.length > 0) {
      rosterNotes[row.driverId] = withNotes(rosterNotes[row.driverId] ?? "", his);
    }
  }
  return { ...session, rosterNotes };
}
