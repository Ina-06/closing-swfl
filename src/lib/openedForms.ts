import type { Entry } from "@/lib/types";

/**
 * A row the closer made by opening the form on a dashed name.
 *
 * The form needs a row to save into, but opening it is not the driver being
 * on the sheet: he is until dispatch enters him or the closer clocks him out.
 * So the row remembers the place it was made with (`openedSeq`). Dispatch
 * entering him gives it a place of its own, and from then on the two differ.
 */

type OnRoster = readonly { driverId: string }[];

/** Opened by the closer, and neither clocked out nor entered by dispatch. */
export function openedOnly(entry: Entry): boolean {
  return (
    typeof entry.openedSeq === "number" &&
    entry.openedSeq === entry.seq &&
    entry.status !== "clockedOut" &&
    // Anything dispatch typed on it means they have him, whatever the place.
    !entry.eta &&
    !entry.clockOutManual &&
    !entry.returnsRaw &&
    !entry.performance &&
    !entry.metric &&
    !entry.infractions &&
    !entry.quality &&
    !entry.rescues
  );
}

/** Opened and closed again with nothing recorded: as if it never happened. */
export function openedAndLeft(entry: Entry): boolean {
  return (
    openedOnly(entry) &&
    !entry.vanConfirmed &&
    !entry.vanIssues &&
    !entry.grounded &&
    typeof entry.vanOk !== "boolean" &&
    CHECKS.every((field) => typeof entry[field] !== "boolean") &&
    Object.keys(entry.extraChecks ?? {}).length === 0
  );
}

const CHECKS = [
  "fuel",
  "key",
  "charger",
  "sharpie",
  "mobile",
  "snack",
  "ankleBoots",
  "iceCleats",
  "lights",
  "bungees",
  "doors",
  "tires",
  "wiperFluid",
  "coolant",
  "sandBags",
] as const satisfies readonly (keyof Entry)[];

/**
 * Only a name on the roster can go back to being one. Anybody else would be on
 * no list at all, so his row stays.
 */
function without(entries: readonly Entry[], roster: OnRoster, hide: (entry: Entry) => boolean) {
  const names = new Set(roster.map((row) => row.driverId));
  return entries.filter((entry) => !(hide(entry) && names.has(entry.driverId)));
}

/** The rows dispatch counts as entered. The rest are still to call in. */
export function enteredRows(entries: readonly Entry[], roster: OnRoster): Entry[] {
  return without(entries, roster, openedOnly);
}

/** The rows with something on them. The rest are still dashed names. */
export function startedRows(entries: readonly Entry[], roster: OnRoster): Entry[] {
  return without(entries, roster, openedAndLeft);
}
