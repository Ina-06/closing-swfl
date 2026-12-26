import { parseReturns } from "@/lib/returns";
import type { Entry } from "@/lib/types";

/**
 * Returns by reason rather than by driver: "40 Access, 25 Bad weather".
 *
 * The reasons are typed by hand, so the same one turns up spelled several
 * ways. Those are counted together here and nowhere else: what was typed is
 * never changed, on the screen, the PDF or the spreadsheet.
 */
export type ReturnType = { key: string; label: string; count: number };

/** Reasons with a short form, or worth spelling one way. */
const KNOWN: { label: string; also: string[] }[] = [
  { label: "RNI (Not on itinerary)", also: ["rni", "not on itinerary", "not in itinerary", "route not on itinerary"] },
  { label: "OODT (Out of delivery time)", also: ["oodt", "out of delivery time", "ran out of delivery time", "out of delivery"] },
  { label: "Unsafe due to dog", also: ["unsafe due to dog"] },
  { label: "Bad weather", also: ["bad weather"] },
  { label: "Can't find address", also: ["cant find address"] },
  { label: "Business closed", also: ["business closed"] },
  { label: "Customer unavailable", also: ["customer unavailable"] },
  { label: "Access", also: ["access"] },
  { label: "Damaged", also: ["damaged"] },
  { label: "Missing", also: ["missing"] },
];
const OODT = KNOWN[1].label;
const NO_REASON = "No reason given";

function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Slips between two words, two letters swapped counting as one. */
function slips(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}

/** Short words must be right, give or take two letters swapped or an s: dog is not fog. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  if (short >= 3 && (a === `${b}s` || b === `${a}s`)) return true;
  if (short <= 4) {
    return (
      short >= 2 &&
      a.length === b.length &&
      slips(a, b) === 1 &&
      [...a].sort().join("") === [...b].sort().join("")
    );
  }
  return slips(a, b) <= (short >= 8 ? 2 : 1);
}

function sameReason(a: string[], b: string[]): boolean {
  if (a.join("") === b.join("")) return true;
  // One word on its own that short is a code, and a code is exact.
  if (a.length === 1 && b.length === 1 && Math.min(a[0].length, b[0].length) <= 4) return false;
  return a.length === b.length && a.every((word, index) => sameWord(word, b[index]));
}

function knownLabel(text: string): string | null {
  const said = words(text);
  return (
    KNOWN.find((known) => known.also.some((also) => sameReason(said, also.split(" "))))?.label ??
    null
  );
}

/** One row's returns, reason by reason, with whatever nobody explained at the end. */
function reasonsOn(entry: Pick<Entry, "returnsRaw">): { count: number; text: string }[] {
  const parsed = parseReturns(entry.returnsRaw);
  const reasons = parsed.reasons.map(({ count, text }) => ({ count, text }));
  if (parsed.count === null) return reasons;
  if (reasons.length === 0) {
    // "3R OODT": one reason for all of them, so nobody typed the 3 twice.
    const text = entry.returnsRaw.trim().replace(/^\d+\s*R\b/i, "").trim();
    return parsed.count > 0 ? [{ count: parsed.count, text }] : [];
  }
  const left = parsed.count - reasons.reduce((sum, reason) => sum + reason.count, 0);
  return left > 0 ? [...reasons, { count: left, text: "" }] : reasons;
}

/** The whole night by reason, most first. */
export function returnsByType(entries: readonly Pick<Entry, "returnsRaw">[]): ReturnType[] {
  const spellings = new Map<string, { said: string[]; count: number; label: string }>();
  let unexplained = 0;
  for (const entry of entries) {
    for (const { count, text } of reasonsOn(entry)) {
      const said = words(text);
      if (said.length === 0) {
        unexplained += count;
        continue;
      }
      const label = knownLabel(text);
      const key = label ?? said.join(" ");
      const was = spellings.get(key);
      const written = text.replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, "");
      if (was) was.count += count;
      else
        spellings.set(key, {
          said,
          count,
          label: label ?? written.charAt(0).toUpperCase() + written.slice(1),
        });
    }
  }

  // The spelling used most is the one the others are folded into.
  const types: (ReturnType & { said: string[] })[] = [];
  for (const [key, spelling] of [...spellings].sort((a, b) => b[1].count - a[1].count)) {
    const same = types.find((type) => sameReason(type.said, spelling.said));
    if (same) same.count += spelling.count;
    else types.push({ key, label: spelling.label, count: spelling.count, said: spelling.said });
  }
  const list = types
    .map(({ key, label, count }) => ({ key, label, count }))
    .filter((type) => type.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return unexplained > 0
    ? [...list, { key: "", label: NO_REASON, count: unexplained }]
    : list;
}

/** How many of a driver's returns were out of delivery time. */
export function oodtOn(entry: Pick<Entry, "returnsRaw">): number {
  return reasonsOn(entry).reduce(
    (sum, { count, text }) => sum + (text && knownLabel(text) === OODT ? count : 0),
    0,
  );
}
