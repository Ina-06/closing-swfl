import { countInfractions } from "@/lib/infractions";
import { oodtOn } from "@/lib/returnTypes";
import type { Entry } from "@/lib/types";

/**
 * The two numbers that describe the night rather than a driver.
 *
 * Both screens carry them, and they have to agree. A dispatcher reading "7
 * returns" off a laptop and the closer reading "6" off a phone is worse than
 * neither of them having the figure at all, so it is counted once, here, and
 * both sides render the same object.
 */
export type NightTotals = {
  /** Packages that came back. */
  returns: number;
  /** Of those, how many were out of delivery time. */
  oodt: number;
  /** Things drivers picked up tonight, not drivers who picked something up. */
  infractions: number;
};

/**
 * Returns for one driver.
 *
 * Exported as well as summed, because the cards carry the figure now and the
 * one on the card has to be the same arithmetic as the one in the total. A
 * driver's row saying 3 while the night says 7 across three drivers is the
 * kind of disagreement nobody can resolve standing in a yard.
 *
 * `returnsCount` is the leading `2R` the dispatcher types and is what this is
 * normally reading. When there is no total in front — "1 RNI 1 Can't find
 * address", typed fast mid-wave — the reasons are added up instead, which is
 * the same arithmetic their own screen shows them under the field.
 *
 * A line with words and no figures at all counts as nothing. Returns are a
 * quantity of parcels, and there is no honest number to take from prose.
 */
export function returnsOn(entry: Entry): number {
  if (entry.returnsCount !== null) return entry.returnsCount;
  return entry.returnsReasons.reduce(
    (running, reason) => running + reason.count,
    0,
  );
}

/**
 * Infractions for one driver.
 *
 * The parser first, same as everywhere else — "1 speeding 2 distraction" is
 * three. Where it comes back with nothing but there is text in the field, that
 * counts as one, and this is the one place in the app that does that.
 *
 * It is deliberate rather than sloppy. Per driver the app refuses to invent a
 * figure, because a bare "1" printed beside "Spoke to him about his scan rate"
 * reads as a number somebody wrote down. In a total it is the opposite way
 * round: an infraction is an event, the field is never filled in for nothing,
 * and a night counter saying zero while a driver has an infraction against him
 * is the count being wrong rather than cautious.
 */
export function infractionsOn(entry: Entry): number {
  const counted = countInfractions(entry.infractions);
  if (counted !== null) return counted;
  return entry.infractions.trim() === "" ? 0 : 1;
}

/** One driver under one of the night's figures, and his share of it. */
export type BreakdownLine = {
  driverId: string;
  fullName: string;
  count: number;
  /** Of his returns, how many were out of delivery time. */
  oodt?: number;
};

/**
 * Who a night total actually belongs to.
 *
 * The figures at the top of the closer's phone answer "how many" and are the numbers
 * somebody asks for at End Day. This answers the question straight after it,
 * which is the one he cannot get off a total: which of them, and who has more
 * than one. Until now the only way was to read forty rows.
 *
 * Summed by driver rather than by row. A second trip is a second row under one
 * name, and a man does not have two separate infractions — or two separate
 * piles of returns — because he went back out. The list has to read the way
 * the closer would say it out loud.
 *
 * Worst first, because that is the order the conversation happens in. Ties go
 * alphabetically so the list does not reshuffle itself under his thumb every
 * time a snapshot lands.
 *
 * One function for both figures, taking the per-driver count as an argument,
 * because the only thing that differs between them is which number is being
 * added up. Two copies would have drifted the first time one of them learned
 * something about second trips.
 */
function byDriver(
  entries: Entry[],
  countOn: (entry: Entry) => number,
): BreakdownLine[] {
  const lines = new Map<string, BreakdownLine>();

  for (const entry of entries) {
    const count = countOn(entry);
    if (count === 0) continue;

    // Keyed by driver where there is one, and by row otherwise — an entry with
    // no driverId behind it is still somebody, and dropping it would make the
    // list disagree with the total above it.
    const key = entry.driverId || `entry:${entry.id}`;
    const line = lines.get(key);

    if (line) line.count += count;
    else
      lines.set(key, {
        driverId: entry.driverId,
        fullName: entry.fullName,
        count,
      });
  }

  return [...lines.values()].sort(
    (a, b) => b.count - a.count || a.fullName.localeCompare(b.fullName),
  );
}

export function infractionsByDriver(entries: Entry[]): BreakdownLine[] {
  return byDriver(entries, infractionsOn);
}

/**
 * Who is bringing packages back, and how many each.
 *
 * The same question as the infractions list and worth asking for the same
 * reason: "seven returns" is the figure that gets read out at End Day, and
 * "whose" is what gets asked half a second later. Seven off one driver and one
 * each off seven are the same total and two completely different nights.
 */
export function returnsByDriver(entries: Entry[]): BreakdownLine[] {
  const late = new Map(byDriver(entries, oodtOn).map((line) => [line.driverId || line.fullName, line.count]));
  return byDriver(entries, returnsOn).map((line) => ({
    ...line,
    oodt: late.get(line.driverId || line.fullName),
  }));
}

export function nightTotals(entries: Entry[]): NightTotals {
  return entries.reduce<NightTotals>(
    (running, entry) => ({
      returns: running.returns + returnsOn(entry),
      oodt: running.oodt + oodtOn(entry),
      infractions: running.infractions + infractionsOn(entry),
    }),
    { returns: 0, oodt: 0, infractions: 0 },
  );
}

/**
 * Who is on rescues tonight, split the two ways it can go.
 *
 * Rescues are signed — +23 he picked up off somebody, -11 taken off him — so
 * one list of counts would put a man who helped beside a man who needed help
 * with nothing but a minus sign between them. Two lists, each worst first in
 * its own sense: the biggest rescuer at the top of one, the driver who had the
 * most taken off him at the top of the other. Counts are in packages and the
 * lines carry them unsigned; which list a line is on says the sign.
 *
 * Summed by driver for the same reason as everything above. A second trip that
 * picked up more packages is more of the same rescue, not a second man.
 */
export function rescuesByDriver(entries: Entry[]): {
  rescuing: BreakdownLine[];
  rescued: BreakdownLine[];
} {
  return {
    rescuing: byDriver(entries, (entry) => Math.max(0, entry.rescues)),
    rescued: byDriver(entries, (entry) => Math.max(0, -entry.rescues)),
  };
}

/**
 * Packages moved on rescues tonight — the figure on the pill.
 *
 * One number, not two. Every package picked up was taken off somebody, so the
 * two sides should match; when they do not it is because only one half was
 * typed, and the larger side is the one closest to what actually happened.
 */
export function rescuedPackages(entries: Entry[]): number {
  let given = 0;
  let taken = 0;
  for (const entry of entries) {
    if (entry.rescues > 0) given += entry.rescues;
    else taken -= entry.rescues;
  }
  return Math.max(given, taken);
}
