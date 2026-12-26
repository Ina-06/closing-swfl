import { GEAR_CHECKS, VAN_CHECKS, type CheckField } from "@/lib/constants";
import type { Entry } from "@/lib/types";

/**
 * Every box on the closing form, laid out on the settings screen.
 *
 * Two lists with the Van issues bar between them. The bar itself is not a box
 * and cannot move: it opens the writing under it. Which side a box is on means
 * something: the ones above are printed on the PDF, the ones below are not.
 *
 * One document holds both (settings/closingForm), and every open phone follows
 * it live. The boxes the form came with are named fields on the entry, so they
 * keep their field name as their id whatever they are called or wherever they
 * go; a box added later is a key in the entry's `extraChecks`.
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
  /** Left off a DA's form for a week once he has it 7 shifts running. See lib/boxStreaks. */
  track: boolean;
};

export type FormLayout = { above: FormBox[]; below: FormBox[] };

/** On the whole form, and above Van issues, where each is a column on the PDF. */
export const MAX_BOXES = 24;
export const MAX_ABOVE = 16;
export const MAX_BOX_LABEL = 24;

const BUILT_IN = [...VAN_CHECKS, ...GEAR_CHECKS];

const plain = (check: { field: string; label: string }): FormBox => ({
  id: check.field,
  label: check.label,
  width: 1,
  tall: false,
  track: false,
});

/** What the form had before there was a settings screen. */
export const DEFAULT_FORM: FormLayout = {
  above: VAN_CHECKS.map(plain),
  below: GEAR_CHECKS.map(plain),
};

export function allBoxes(form: FormLayout): FormBox[] {
  return [...form.above, ...form.below];
}

function builtIn(id: string) {
  return BUILT_IN.find((check) => check.field === id) ?? null;
}

function builtInField(id: string): CheckField | null {
  return builtIn(id)?.field ?? null;
}

/**
 * The boxes about the van itself, for the screens that ask how a van was left:
 * everything above Van issues, and the van's own checks wherever they went.
 */
export function vanBoxes(form: FormLayout): FormBox[] {
  const van = new Set<string>(VAN_CHECKS.map((check) => check.field));
  return [...form.above, ...form.below.filter((box) => van.has(box.id))];
}

/** The PDF's column heading: the short name, unless the box was renamed. */
export function boxHeading(box: FormBox): string {
  const known = builtIn(box.id);
  return (known?.label === box.label ? known.short : box.label).toUpperCase();
}

/** What was ticked for this box on this driver. */
export function boxValue(
  entry: Partial<Pick<Entry, CheckField | "extraChecks">>,
  id: string,
): boolean | null {
  const field = builtInField(id);
  const value = field ? entry[field] : entry.extraChecks?.[id];
  return typeof value === "boolean" ? value : null;
}

/** One box as a write: its own field, or one key in the entry's map. */
export function boxPatch(
  id: string,
  value: boolean | null,
): Record<string, boolean | null> {
  return { [builtInField(id) ?? `extraChecks.${id}`]: value };
}

/** Letters and digits only: the id is part of a Firestore field path. */
export function newBoxId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `b${Date.now().toString(36)}${random}`;
}

/** One or two letters for the dispatcher's small chips: "Phone Mount" → "PM". */
export function boxLetters(box: Pick<FormBox, "id" | "label">): string {
  const known = builtIn(box.id);
  if (known?.label === box.label) return known.letter;
  const words: string[] = box.label.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return "?";
  return words.length === 1
    ? words[0].charAt(0).toUpperCase()
    : (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/**
 * The saved list, read defensively. Null when there is no list to read, which
 * is not the same as an empty one: every box may have been removed on purpose.
 */
function readBoxes(raw: unknown, seen: Set<string>): FormBox[] | null {
  if (!Array.isArray(raw)) return null;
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
      track: item.track === true,
    });
  }
  return boxes.slice(0, MAX_BOXES);
}

/**
 * The saved form. `boxes` is the list below Van issues, from when those were
 * the only ones that could change; a form saved back then has no `above`, and
 * still has the twelve it always had there.
 */
export function readForm(data: { above?: unknown; boxes?: unknown } | undefined): FormLayout {
  const seen = new Set<string>();
  const above = readBoxes(data?.above, seen);
  const below = readBoxes(data?.boxes, seen);
  const left = (boxes: FormBox[]) => boxes.filter((box) => !seen.has(box.id));
  return {
    above: above ?? left(DEFAULT_FORM.above),
    below: below ?? left(DEFAULT_FORM.below),
  };
}

/**
 * A box that was taken off and added again under its own name is that box:
 * "Fuel" goes back to being the fuel check, with the answers it had and the
 * "No fuel" it writes, rather than a new box that only looks like it.
 */
export function withKnownBoxes(form: FormLayout, saved: FormLayout): FormLayout {
  const old = new Set(allBoxes(saved).map((box) => box.id));
  const used = new Set(allBoxes(form).map((box) => box.id));
  const settle = (box: FormBox): FormBox => {
    if (old.has(box.id) || builtIn(box.id)) return box;
    const name = box.label.trim().toLowerCase();
    const known = BUILT_IN.find(
      (check) => !used.has(check.field) && check.label.toLowerCase() === name,
    );
    if (!known) return box;
    used.add(known.field);
    return { ...box, id: known.field };
  };
  return { above: form.above.map(settle), below: form.below.map(settle) };
}

/** Why this form cannot be saved, or null when it can. */
export function formProblem(form: FormLayout): string | null {
  const seen = new Set<string>();
  for (const box of allBoxes(form)) {
    const label = box.label.trim();
    if (!label) return "One box has no name. Type one, or remove the box.";
    const key = label.toLowerCase();
    if (seen.has(key)) return `Two boxes are called “${label}”. Rename one.`;
    seen.add(key);
  }
  if (form.above.length > MAX_ABOVE) {
    return `The PDF has room for ${MAX_ABOVE} boxes above Van issues. Move ${form.above.length - MAX_ABOVE} below it.`;
  }
  return null;
}
