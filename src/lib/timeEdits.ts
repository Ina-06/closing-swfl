import type { Entry, RosterEntry, Session, TimeEdit } from "@/lib/types";

/**
 * HR's changes to a driver's hours, each one a job the driver has to do.
 *
 * An edit is something the driver submits himself. HR writes it, the closer
 * tells him about it at the van, and it is over when somebody marks it
 * submitted. Until then it stays with him from one night to the next, which is
 * why it is a record of its own and not a field on the night.
 *
 * Looked up by driverId everywhere, never by entry id: it is about a person.
 * He may have two rows because he went back out, or none yet, and the answer
 * is the same.
 */

/** How an edit typed before they were records is told apart. See withOldEdits. */
const OLD_EDIT = "old:";

/** Still on tonight's session, so there is no record to mark submitted yet. */
export function isOldEdit(edit: TimeEdit): boolean {
  return edit.id.startsWith(OLD_EDIT);
}

/**
 * The records, with any edit still sitting on tonight's session beside them.
 *
 * Edits used to be a map on the night. One typed there before the change still
 * has to be seen tonight; the HR screen turns it into a record when it is next
 * opened (adoptOldEdits), after which there is nothing here to add.
 */
export function withOldEdits(
  edits: readonly TimeEdit[],
  session: Session | null,
): TimeEdit[] {
  if (!session) return [...edits];
  const names = new Map(session.roster.map((row) => [row.driverId, row.fullName]));
  const old = Object.entries(session.timeEdits).map(([driverId, text]) => ({
    id: `${OLD_EDIT}${driverId}`,
    driverId,
    fullName: names.get(driverId) ?? "",
    text,
    nightKey: session.date,
    writtenAt: 0,
    submitted: false,
    submittedBy: "" as const,
    submittedNight: "",
  }));
  return [...edits, ...old];
}

/** Oldest first: by night, then by when it was written. */
export function byWritten(a: TimeEdit, b: TimeEdit): number {
  return a.nightKey.localeCompare(b.nightKey) || a.writtenAt - b.writtenAt;
}

/** One driver's edits, oldest first — the order they were asked for. */
export function editsFor(edits: readonly TimeEdit[], driverId: string): TimeEdit[] {
  return edits
    .filter((edit) => edit.driverId === driverId)
    .sort(byWritten);
}

/** The ones he still has to submit, as one block of text, or "". */
export function openEditText(edits: readonly TimeEdit[], driverId: string): string {
  return editsFor(edits, driverId)
    .filter((edit) => !edit.submitted)
    .map((edit) => edit.text.trim())
    .join("\n\n");
}

/**
 * What the closer's sheet lists: everything open, and what he marked submitted
 * tonight, so a wrong tap can be undone. One HR marked is simply gone.
 */
export function editsForCloser(
  edits: readonly TimeEdit[],
  driverId: string,
): TimeEdit[] {
  return editsFor(edits, driverId).filter(
    (edit) => !edit.submitted || edit.submittedBy === "closer",
  );
}

/**
 * Everyone HR could write an edit against tonight, in one alphabet.
 *
 * The roster, plus anybody who only exists as an entry: a driver who turned up
 * unannounced was still on the clock. Deduplicated by driverId, so a second
 * trip is one name on this list and not two.
 */
export type TimeEditTarget = {
  driverId: string;
  fullName: string;
  /** Present when the name came off tonight's roster, for the flags. */
  roster?: RosterEntry;
  /** He has a row on tonight's sheet. */
  entered: boolean;
};

export function timeEditTargets(
  session: Session,
  entries: Entry[],
): TimeEditTarget[] {
  const byDriver = new Map<string, TimeEditTarget>();

  for (const row of session.roster) {
    byDriver.set(row.driverId, {
      driverId: row.driverId,
      fullName: row.fullName,
      roster: row,
      entered: false,
    });
  }

  for (const entry of entries) {
    // The entry's name wins over the roster's. It is the one that was copied
    // onto the sheet, so it is the one HR is reading everywhere else.
    byDriver.set(entry.driverId, {
      driverId: entry.driverId,
      fullName: entry.fullName,
      roster: byDriver.get(entry.driverId)?.roster,
      entered: true,
    });
  }

  return [...byDriver.values()].sort((a, b) =>
    a.fullName.localeCompare(b.fullName),
  );
}
