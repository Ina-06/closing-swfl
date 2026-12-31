/**
 * What the DVIC checks found over some nights, for Settings: the counts, and
 * the file that is downloaded to tune the damage check with. No driver's name
 * is in it, and no photos: those are in Cortex, by van and time.
 */
export type HistoryFinding = {
  side: string;
  part: string;
  words: string;
  kind: string;
  confidence: string;
  /** "new", or why it may be old. */
  when: "new" | "maybe old" | "looks the same before";
  answer: "real" | "not damage" | "not answered";
  answeredAt: string;
};

export type HistoryCheck = {
  state: string;
  error: string;
  model: string;
  tries: number;
  cost: number;
  /** Gemini's part of it, and from the closer saving the van to the answer. */
  seconds: number;
  secondsFindingParts: number;
  secondsFromSave: number | null;
  findings: HistoryFinding[];
  thereBefore: { side: string; words: string }[];
  notSeen: { side: string; reason: string }[];
  sidesWithoutPrePhoto: string[];
};

export type HistoryVan = {
  night: string;
  van: string;
  postDvic: "done" | "not done" | "not checked";
  readError: string;
  inspections: { phase: "pre" | "post"; at: string; photos: number | null }[];
  checks: HistoryCheck[];
  /** What the closer typed in Van issues himself. Damage in here and not in the findings was missed. */
  closerTyped: string[];
  /** What the app put there for him. */
  appAdded: string[];
};

export type HistoryCounts = {
  vans: number;
  done: number;
  notDone: number;
  notChecked: number;
  looked: number;
  failed: number;
  findings: number;
  real: number;
  notDamage: number;
  typed: number;
  cost: number;
  /** The middle van, from Save to the answer. Null with none. */
  seconds: number | null;
};

/** One download. Longer than this is more than one answer can carry. */
export const MOST_NIGHTS = 31;

export function countHistory(vans: readonly HistoryVan[]): HistoryCounts {
  const checks = vans.flatMap((one) => one.checks);
  const findings = checks.flatMap((one) => one.findings);
  const waits = checks
    .flatMap(({ state, secondsFromSave }) => (state === "done" && secondsFromSave !== null ? [secondsFromSave] : []))
    .sort((a, b) => a - b);
  const having = (state: HistoryVan["postDvic"]) => vans.filter((one) => one.postDvic === state).length;
  return {
    vans: vans.length,
    done: having("done"),
    notDone: having("not done"),
    notChecked: having("not checked"),
    looked: checks.filter(({ state }) => state === "done").length,
    failed: checks.filter(({ state }) => state === "failed").length,
    findings: findings.length,
    real: findings.filter(({ answer }) => answer === "real").length,
    notDamage: findings.filter(({ answer }) => answer === "not damage").length,
    typed: vans.filter(({ closerTyped }) => closerTyped.length > 0).length,
    cost: checks.reduce((sum, one) => sum + one.cost, 0),
    seconds: waits.length > 0 ? waits[Math.floor(waits.length / 2)] : null,
  };
}

/** A night key some days on, or back. Calendar arithmetic, in UTC. */
export function nightPlus(night: string, days: number): string {
  const day = new Date(`${night}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Monday to Sunday, `back` weeks before the one `night` is in. */
export function weekOf(night: string, back = 0): { from: string; to: string } {
  const from = nightPlus(night, -((new Date(`${night}T00:00:00Z`).getUTCDay() + 6) % 7) - back * 7);
  return { from, to: nightPlus(from, 6) };
}
