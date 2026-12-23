import { GEAR_CHECKS } from "@/lib/constants";
import type { Entry } from "@/lib/types";

/**
 * The boxes under Van issues: the ones the settings screen can change.
 *
 * The tiles above Van issues are VAN_CHECKS and live in code — each is a named
 * field on the entry, a column on the PDF and a line in firestore.rules. These
 * are the opposite: seasonal, and nobody's column. One document holds the list
 * (settings/closingForm), and every open phone follows it live.
 */
export type BoxWidth = 1 | 2 | 3;

export type FormBox = {
  /** Never changes and never reused, so a renamed box keeps its answers. */
  id: string;
  label: string;
  /** Columns across, out of three. */
  width: BoxWidth;
  /** Two rows high instead of one. */
  tall: boolean;
};

export const MAX_BOXES = 12;
export const MAX_BOX_LABEL = 24;

/**
 * What the form had before there was a settings screen, and what it shows
 * until somebody saves a change. Their ids are the entry's own field names —
 * see boxValue — so every night already written still reads right.
 */
export const DEFAULT_BOXES: FormBox[] = GEAR_CHECKS.map((check) => ({
  id: check.field,
  label: check.label,
  width: 1,
  tall: false,
}));

type GearField = (typeof GEAR_CHECKS)[number]["field"];

function gearField(id: string): GearField | null {
  return GEAR_CHECKS.find((check) => check.field === id)?.field ?? null;
}

/** What was ticked for this box on this driver. */
export function boxValue(entry: Entry, id: string): boolean | null {
  const field = gearField(id);
  return field ? entry[field] : (entry.extraChecks[id] ?? null);
}

/** One box as a write: its own field, or one key in the entry's map. */
export function boxPatch(
  id: string,
  value: boolean | null,
): Record<string, boolean | null> {
  return { [gearField(id) ?? `extraChecks.${id}`]: value };
}

/** Letters and digits only: the id is part of a Firestore field path. */
export function newBoxId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `b${Date.now().toString(36)}${random}`;
}

/** One or two letters for the dispatcher's small chips: "Phone Mount" → "PM". */
export function boxLetters(label: string): string {
  const words: string[] = label.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return "?";
  return words.length === 1
    ? words[0].charAt(0).toUpperCase()
    : (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/**
 * The saved list, read defensively. Null when there is no list to read, which
 * is not the same as an empty one: every box may have been removed on purpose.
 */
export function readBoxes(raw: unknown): FormBox[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const boxes: FormBox[] = [];
  for (const item of raw) {
    const id = typeof item?.id === "string" ? item.id : "";
    const label = typeof item?.label === "string" ? item.label.trim() : "";
    if (!/^[A-Za-z0-9]{1,40}$/.test(id) || !label || seen.has(id)) continue;
    seen.add(id);
    boxes.push({
      id,
      label: label.slice(0, MAX_BOX_LABEL),
      width: item.width === 2 || item.width === 3 ? item.width : 1,
      tall: item.tall === true,
    });
  }
  return boxes.slice(0, MAX_BOXES);
}

/** Why this list cannot be saved, or null when it can. */
export function boxesProblem(boxes: readonly FormBox[]): string | null {
  const seen = new Set<string>();
  for (const box of boxes) {
    const label = box.label.trim();
    if (!label) return "One box has no name. Type one, or remove the box.";
    const key = label.toLowerCase();
    if (seen.has(key)) return `Two boxes are called “${label}”. Rename one.`;
    seen.add(key);
  }
  return null;
}
