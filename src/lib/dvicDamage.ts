import { PHOTO_VIEWS, type DvicPhotoView, type DvicView } from "@/lib/dvic";

/**
 * What looking at a van's DVIC photos found, and what to say.
 *
 * A side with a pre-trip photo is compared with it. Many pre-trips have none,
 * so a side without one is looked at by itself, and what is on it may be old.
 *
 * Pure, like lib/dvic. Two rules: never "no new damage" when a side of the van
 * could not be judged, and nothing here is a fact until the closer says so.
 *
 * The inside is different. Only its seats matter much, and it is often dark:
 * not seeing it is said, and does not make a van "partly checked".
 */

export const DAMAGE_KINDS = [
  "dent",
  "scratch",
  "crack",
  "broken",
  "light",
  "tire",
  "glass",
  "leftBehind",
  "other",
] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number];

export const CONFIDENCES = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** Why a side could not be compared, and how it is said. */
export const SKIP_WORDS = {
  tooDark: "too dark",
  blurry: "blurry",
  otherAngle: "different angle",
  blocked: "something in the way",
  notShown: "not in both photos",
  noPhoto: "no photo",
  failed: "no answer from Gemini",
  other: "not clear enough",
} as const;
export type SkipReason = keyof typeof SKIP_WORDS;
export const SKIP_REASONS = Object.keys(SKIP_WORDS) as SkipReason[];

export const VIEW_LABEL: Record<DvicPhotoView, string> = {
  front: "Front",
  driver: "Driver side",
  back: "Back",
  passenger: "Passenger side",
  cab: "Cab",
  cargo: "Cargo",
};

export const INSIDE: readonly DvicPhotoView[] = ["cab", "cargo"];
export const isInside = (view: DvicPhotoView) => INSIDE.includes(view);

/** Top, left, bottom, right on the post photo, in thousandths of it. */
export type DamageBox = [number, number, number, number];
export type Decision = "real" | "no";

export type Finding = {
  id: string;
  view: DvicPhotoView;
  /** Where on the van: "Rear bumper, driver side". */
  area: string;
  kind: DamageKind;
  /** What goes in Van issues when he says it is real. */
  text: string;
  confidence: Confidence;
  box: DamageBox | null;
  /** It may have been there before the route. */
  old: boolean;
  /** The pre-trip photo seems to show it too. */
  same: boolean;
  decision: Decision | null;
};
/** Damage the pre-trip photos show as well. */
export type Already = { view: DvicPhotoView; area: string; text: string };
export type Skipped = { view: DvicPhotoView; reason: SkipReason };

export type DvicAi = {
  state: "running" | "waiting" | "done" | "failed";
  /** When it was last heard of. */
  at: number;
  findings: Finding[];
  skipped: Skipped[];
  already: Already[];
  /** Sides with no pre-trip photo, looked at by themselves. */
  alone: DvicPhotoView[];
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  list.includes(value as T);

export function readBox(value: unknown): DamageBox | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  if (!value.every((one) => typeof one === "number" && one >= 0 && one <= 1000)) return null;
  const [top, left, bottom, right] = value as DamageBox;
  return bottom > top && right > left ? [top, left, bottom, right] : null;
}

/** A van's stored results, by the post-trip each one is about. */
export function readAi(value: unknown): Record<string, DvicAi> {
  const all: Record<string, DvicAi> = {};
  for (const [id, one] of Object.entries((value as Record<string, Record<string, unknown>>) ?? {})) {
    if (!oneOf(["running", "waiting", "done", "failed"] as const, one?.state)) continue;
    const findings: unknown[] = Array.isArray(one.findings) ? one.findings : [];
    const already: unknown[] = Array.isArray(one.already) ? one.already : [];
    const skipped: unknown[] = Array.isArray(one.skipped) ? one.skipped : [];
    const at = (one.at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    all[id] = {
      state: one.state,
      at,
      findings: findings.flatMap((item): Finding[] => {
        const found = item as Record<string, unknown> | null;
        if (!found || !oneOf(PHOTO_VIEWS, found.view) || !text(found.id)) return [];
        return [
          {
            id: text(found.id),
            view: found.view,
            area: text(found.area),
            kind: oneOf(DAMAGE_KINDS, found.kind) ? found.kind : "other",
            text: text(found.text),
            confidence: oneOf(CONFIDENCES, found.confidence) ? found.confidence : "low",
            box: readBox(found.box),
            old: found.old === true,
            same: found.same === true,
            decision: oneOf(["real", "no"] as const, found.decision) ? found.decision : null,
          },
        ];
      }),
      skipped: skipped.flatMap((item): Skipped[] => {
        const side = item as Record<string, unknown> | null;
        if (!side || !oneOf(PHOTO_VIEWS, side.view)) return [];
        return [{ view: side.view, reason: oneOf(SKIP_REASONS, side.reason) ? side.reason : "other" }];
      }),
      already: already.flatMap((item): Already[] => {
        const seen = item as Record<string, unknown> | null;
        if (!seen || !oneOf(PHOTO_VIEWS, seen.view) || !text(seen.text)) return [];
        return [{ view: seen.view, area: text(seen.area), text: text(seen.text) }];
      }),
      alone: PHOTO_VIEWS.filter((view) => Array.isArray(one.alone) && one.alone.includes(view)),
    };
  }
  return all;
}

export type DamageView =
  /** Nothing to compare until he has done his Post DVIC. */
  | { state: "waiting" }
  | { state: "running" }
  | { state: "notChecked"; why: "noPhotos" | "" }
  | {
      state: "checked";
      inspectionId: string;
      /** High and medium. */
      sure: Finding[];
      unsure: Finding[];
      skipped: Skipped[];
      already: Already[];
      alone: DvicPhotoView[];
    };

/** How long it can say it is looking before it stops promising an answer. */
export const LOOKING_MS = 5 * 60_000;

/** What to say under the Post DVIC, or null for nothing at all. */
export function damageView({
  dvic,
  ai,
  readAt,
  on,
  open,
  now,
}: {
  dvic: DvicView;
  ai: Record<string, DvicAi>;
  /** When the van's page was last read. Its photos follow. */
  readAt: number | null;
  /** Comparing is switched on. */
  on: boolean;
  /** Tonight, and not ended. */
  open: boolean;
  now: number;
}): DamageView | null {
  if (dvic.state !== "done") return on && open ? { state: "waiting" } : null;
  const { post } = dvic;
  const own = ai[post.id];
  if (own?.state === "done") {
    // What is new for certain comes before what may have been there for weeks.
    const findings = [...own.findings].sort((a, b) => Number(a.old) - Number(b.old));
    return {
      state: "checked",
      inspectionId: post.id,
      sure: findings.filter((one) => one.confidence !== "low"),
      unsure: findings.filter((one) => one.confidence === "low"),
      skipped: own.skipped,
      already: own.already,
      alone: own.alone,
    };
  }
  if (!on && !own) return null;
  if (post.photoCount === 0) return { state: "notChecked", why: "noPhotos" };
  const since = own ? own.at : (readAt ?? 0);
  return on && open && own?.state !== "failed" && now - since < LOOKING_MS
    ? { state: "running" }
    : { state: "notChecked", why: "" };
}

/** What he has not answered yet, leaving out what it was not sure of. */
export const undecided = (view: DamageView | null): Finding[] =>
  view?.state === "checked" ? view.sure.filter((one) => one.decision === null) : [];

type Checked = Extract<DamageView, { state: "checked" }>;

/** The sides of the van it could not judge. The inside is not one of them. */
export const sidesMissed = ({ skipped }: Pick<Checked, "skipped">) => skipped.filter(({ view }) => !isInside(view));

export type SideResult = { label: string; words: string; tone: "fine" | "found" | "missed" };

/** Every side and what was seen on it, so the ones that are fine are said too. */
export function sideResults(damage: Checked): SideResult[] {
  const found = [...damage.sure, ...damage.unsure].filter((one) => one.decision !== "no");
  const why = (view: DvicPhotoView) => damage.skipped.find((one) => one.view === view)?.reason;
  const outside = PHOTO_VIEWS.filter((view) => !isInside(view)).map((view): SideResult => {
    const label = VIEW_LABEL[view];
    if (found.some((one) => one.view === view)) return { label, words: "Possible damage", tone: "found" };
    const reason = why(view);
    if (reason) return { label, words: `Not checked, ${SKIP_WORDS[reason]}`, tone: "missed" };
    return { label, words: damage.alone.includes(view) ? "No damage seen" : "No new damage", tone: "fine" };
  });
  const inside = (label: string, view: DvicPhotoView): SideResult => {
    if (found.some((one) => one.view === view)) return { label, words: "Possible damage", tone: "found" };
    const reason = why(view);
    return reason
      ? { label, words: `Not seen, ${SKIP_WORDS[reason]}`, tone: "missed" }
      : { label, words: "Looks fine", tone: "fine" };
  };
  return [...outside, inside("Seats", "cab"), inside("Cargo area", "cargo")];
}

/** "driver side (too dark), cab (no photo)" */
export const skippedWords = (skipped: readonly Skipped[]) =>
  skipped.map(({ view, reason }) => `${VIEW_LABEL[view].toLowerCase()} (${SKIP_WORDS[reason]})`).join(", ");
