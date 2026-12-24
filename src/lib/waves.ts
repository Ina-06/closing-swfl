import { cleanRosterLine, nameKey } from "@/lib/names";

/**
 * Waves, and reading the opener's paste.
 *
 * A wave is when a driver launches: C0 is cycle 0 at six in the morning, then
 * W0, W1, W2 through the morning. It is written the same short way everywhere
 * in the app — "C0", "W1" — however it arrived. The opener's sheet writes it
 * as "Cycle 0" or "W1🔴", and none of that decoration is the wave.
 */

/**
 * Trainers. The opener's sheet writes "Trn/Resc" in the wave column for them
 * instead of a wave, and the app calls that TRN everywhere — the same blue the
 * TRN tag is on the dispatch sheet. Any mix of the station's words for it,
 * with or without a wave after it ("Trn/Resc W1"): a trainer is a trainer.
 * "Trainee" is not one of them — that is the driver being trained.
 */
export const TRAINER_WAVE = "TRN";

/**
 * BUDs — drivers who leave early. The sheet writes "BUD" where the wave goes
 * (and has no route for them); it shows as a purple BUD bubble, the BUD tag's
 * purple on the dispatch sheet.
 */
export const BUD_WAVE = "BUD";

/** "Resc" on its own — on rescues, not training. The RES tag's colour. */
export const RESCUE_WAVE = "RES";

/**
 * The crash wave: the late one, out around 1 PM. The sheet writes the word
 * where the wave goes, usually on its very first rows, so it is read wherever
 * it is and listed last. A launch wave like any other, not a tag: it has its
 * own count and its own start time.
 */
export const CRASH_WAVE = "Crash";

/** Not a launch wave: a trainer or a BUD. Neither opens a wave group. */
export function isTagWave(wave: string | null | undefined): boolean {
  return wave === TRAINER_WAVE || wave === BUD_WAVE || wave === RESCUE_WAVE;
}
const TRAINER_WORDS = /^(?:(?:trn|trainer|trnr|resc|rescue|rescues|rescuer|res)\b ?)+(?:(?:w|wave|c|cycle|cyc) ?\d{1,2})?$/;

/**
 * "W1🔴" → "W1", "Cycle 0" → "C0", "w 2" → "W2", "Trn/Resc" → "TRN". Null for
 * anything else.
 */
export function normalizeWave(input: string): string | null {
  const plain = input
    // Emoji and anything else that is not a letter, digit or space.
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!plain) return null;

  if (TRAINER_WORDS.test(plain)) {
    return /\b(?:trn|trainer|trnr)\b/.test(plain) ? TRAINER_WAVE : RESCUE_WAVE;
  }
  if (/^(?:bud|buds)$/.test(plain)) return BUD_WAVE;
  if (/^crash(?: (?:route|wave))?$/.test(plain)) return CRASH_WAVE;

  const cycle = /^(?:c|cycle|cyc) ?(\d{1,2})$/.exec(plain);
  if (cycle) return `C${Number(cycle[1])}`;

  const wave = /^(?:w|wave) ?(\d{1,2})$/.exec(plain);
  if (wave) return `W${Number(wave[1])}`;

  return null;
}

/**
 * Where a wave sorts, the same everywhere in the app: trainers first, then
 * every cycle before every wave, then by number — TRN, C0, W0, W1, W2 … —
 * then RES and BUD, then Crash, the last out. A missing wave goes last, because a driver nobody has put
 * in a wave yet is the one to sort out, not the one to launch first.
 */
export function waveRank(wave: string | null | undefined): number {
  if (!wave) return 10_000;
  // Trainers at the top: the station wants them seen before anyone launches.
  if (wave === TRAINER_WAVE) return -1;
  if (wave === RESCUE_WAVE) return 5_500;
  if (wave === BUD_WAVE) return 6_000;
  if (wave === CRASH_WAVE) return 7_000;
  const number = Number(wave.slice(1)) || 0;
  return (wave[0] === "C" ? 0 : 1_000) + number;
}

/** Every wave the add-a-name picker offers, in launch order. */
export const WAVE_CHOICES = ["TRN", "C0", "W0", "W1", "W2", "W3", "RES", "BUD", CRASH_WAVE] as const;

/**
 * The bubble's colours, as Tailwind classes off the tokens in globals.css.
 *
 * C0 white, W0 green, W1 pink, W2 orange, TRN cyan, BUD purple, Crash red — the colours the station already
 * calls them by. Anything past W2 is plain, so a new wave still shows its name
 * without pretending to a colour nobody chose for it.
 */
export function waveTone(wave: string): string {
  switch (wave) {
    case "C0":
      return "border-wave-c0-line bg-wave-c0 text-wave-c0-ink";
    case "W0":
      return "border-wave-w0-line bg-wave-w0 text-wave-w0-ink";
    case "W1":
      return "border-wave-w1-line bg-wave-w1 text-wave-w1-ink";
    case "W2":
      return "border-wave-w2-line bg-wave-w2 text-wave-w2-ink";
    // Solid, so it is never taken for W1's pink.
    case CRASH_WAVE:
      return "border-wave-crash bg-wave-crash text-wave-crash-ink";
    // Cyan, apart from the blue route tag beside it.
    case TRAINER_WAVE:
      return "border-wave-trn-line bg-wave-trn text-wave-trn-ink";
    // And the BUD tag's purple.
    case RESCUE_WAVE:
      return "border-res-line bg-res-soft text-res";
    case BUD_WAVE:
      return "border-bud-line bg-bud-soft text-bud";
    default:
      return "border-line-strong bg-sunken text-ink-muted";
  }
}

/** Natural van order: RT.84 before RT.99 before RT.111, BR before RT. */
export function compareVans(a: string, b: string): number {
  // Blank vans last.
  if (!a.trim() || !b.trim()) return (a.trim() ? 0 : 1) - (b.trim() ? 0 : 1);
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

export type OpenerLine = {
  wave: string | null;
  name: string;
  van: string;
  /** The route — "CX61", "CX94-N1", "TX98" — or "" when the sheet had none. */
  route?: string;
  /**
   * What goes under the name: "Trainee" when the wave cell said so, then the
   * last-three-days faults exactly as the sheet wrote them, emoji and all —
   * "⏰DVIC 53 sec", "🚨 Safety".
   */
  notes?: string[];
  /** A BUD's task, when he is added by hand. The sheet never has one. */
  task?: string;
};

/** One wave running today, and how many drivers are on it. */
export type WaveCount = { wave: string; drivers: number };

/**
 * The waves running today, off the list itself, in launch order.
 *
 * Everyone on the wave counts, launched or not: it is the size of the wave,
 * not how many are left. TRN, RES and BUD are not waves, and a wave nobody is
 * on is not there at all.
 */
export function waveCounts(rows: readonly { wave: string | null }[]): WaveCount[] {
  const counts = new Map<string, number>();
  for (const { wave } of rows) {
    if (!wave || isTagWave(wave)) continue;
    counts.set(wave, (counts.get(wave) ?? 0) + 1);
  }
  return [...counts]
    .map(([wave, drivers]) => ({ wave, drivers }))
    .sort((a, b) => waveRank(a.wave) - waveRank(b.wave));
}

/**
 * A wave cell with a word in front of the wave — "trainee W1🔴". The wave is
 * read as usual and the word comes back as a note ("Trainee"). Null when the
 * cell does not end in a wave.
 */
function waveWithLabel(cell: string): { wave: string; label: string } | null {
  const plain = cell
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = /^([\p{L} ]+?) ((?:w|wave|c|cycle|cyc) ?\d{1,2})$/iu.exec(plain);
  if (!match) return null;
  const wave = normalizeWave(match[2]);
  if (!wave) return null;
  const label = match[1].trim().toLowerCase();
  return { wave, label: label.charAt(0).toUpperCase() + label.slice(1) };
}

/** Pictures the sheet puts on a fault: ⏰ 🚨 📉 and the rest. */
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

/**
 * The faults cell: anything with an emoji that is not a wave, or one of the
 * words the sheet uses for them. Checked before the van, because
 * "⏰DVIC 53 sec" has a number in it and would otherwise pass for one.
 */
function readFaults(cell: string): string[] | null {
  if (!PICTOGRAPH.test(cell) && !/\b(dvic|safety|performance)\b/i.test(cell)) {
    return null;
  }
  const faults = cell
    .split(",")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return faults.length > 0 ? faults : null;
}

/**
 * "❌ Post DVIC" on the opener's sheet: he did not complete it last night.
 *
 * It has to have the X in front. "⏰DVIC 53 sec" is a DVIC he did, too fast,
 * and is not this. The X may be the red emoji, one of its plain cousins or the
 * letter, since a sheet copied through another program can lose the emoji.
 */
export function missedPostDvic(notes: readonly string[]): boolean {
  return notes.some((note) =>
    /(?:[❌❎✖✗✘×]|(?<![\p{L}\p{N}])x)\uFE0F?\s*post[\s-]*dvic/iu.test(note),
  );
}

/**
 * A cell that reads as a route: two letters, then digits, then optionally a
 * dash and a suffix — CX61, CX94-N1, TX133. No dot, which is what keeps it
 * apart from a van (RT.84). Returned upper-cased, or null.
 */
export function readRoute(cell: string): string | null {
  const plain = cell.trim().replace(/\s+/g, "");
  // Also "CX-61", "CX61A" and "CX61.N1" — the sheet is typed by hand.
  return /^[a-z]{2}-?\d{1,4}(?:[-.]?[a-z0-9]{1,4})?$/i.test(plain) &&
    !/^[a-z]{2}\.\d/i.test(plain)
    ? plain.toUpperCase()
    : null;
}

/** A cell that reads as a van: letters and digits, like "RT.84 (XL)" or "214". */
function looksLikeVan(cell: string): boolean {
  return /\d/.test(cell);
}

/** A header row out of the sheet — "Wave  Name  Van" — rather than a driver. */
function isHeader(cells: string[]): boolean {
  const words = cells.join(" ").toLowerCase();
  return (
    /\b(name|driver|da)\b/.test(words) &&
    /\b(wave|cycle|van|vehicle|route|cx)\b/.test(words) &&
    !cells.some(looksLikeVan)
  );
}

/**
 * Read a block pasted out of the opener's Excel sheet.
 *
 * Five columns, route · wave · name · van · faults, one driver a line — any of
 * them may be missing (wave · name alone reads fine). Excel copies with tabs
 * between the cells; anything that turned the tabs into runs of spaces on the
 * way (a chat window, an email) is read the same way. Each cell is recognised
 * by what it looks like rather than where it is, so a sheet with the columns
 * in another order still reads right.
 *
 *   - A wave cell carries emoji in the sheet ("W1🔴"); they are dropped.
 *   - A line with no name — a wave typed on an empty row — is skipped.
 *   - A blank wave cell takes the wave from the line above, which is how a
 *     sheet that writes each wave once per group reads.
 *   - The same name twice is kept once, first one wins.
 *   - "Crash" beside another wave, in the route column say, is a Crash.
 *
 * Names get the same cleanup the dispatch paste does (ALL CAPS, numbering).
 */
export function parseOpenerPaste(text: string): OpenerLine[] {
  const lines: OpenerLine[] = [];
  const seen = new Set<string>();
  let lastWave: string | null = null;

  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;

    const cells = raw
      .split(/\t| {2,}/)
      .map((cell) => cell.trim())
      .filter(Boolean);
    if (cells.length === 0 || isHeader(cells)) continue;

    let wave: string | null = null;
    /** The wave a Crash was written beside, which the lines under it are on. */
    let beside: string | null = null;
    let van = "";
    let route = "";
    const nameParts: string[] = [];
    const labels: string[] = [];
    const faults: string[] = [];

    for (const cell of cells) {
      const plainWave = normalizeWave(cell);
      if (wave !== null && plainWave !== null && (wave === CRASH_WAVE || plainWave === CRASH_WAVE)) {
        beside ??= wave === CRASH_WAVE ? plainWave : wave;
        wave = CRASH_WAVE;
        continue;
      }
      let asWave: string | null = wave === null ? plainWave : null;
      if (!asWave && wave === null) {
        const labelled = waveWithLabel(cell);
        if (labelled) {
          asWave = labelled.wave;
          labels.push(labelled.label);
        }
      }
      const asRoute = !asWave && !route ? readRoute(cell) : null;
      const asFaults = !asWave && !asRoute ? readFaults(cell) : null;
      if (asWave) {
        wave = asWave;
      } else if (asRoute) {
        route = asRoute;
      } else if (asFaults) {
        faults.push(...asFaults);
      } else if (!van && looksLikeVan(cell)) {
        van = cell.replace(/\s+/g, " ");
      } else {
        nameParts.push(cell);
      }
    }

    const name = cleanRosterLine(nameParts.join(" "));
    // A wave written on a row of its own still opens a group below it. A
    // trainer does not: he is one line in the middle of somebody's wave, and
    // the blank cells under him still belong to that wave.
    const group = beside ?? wave;
    if (group && !isTagWave(group)) lastWave = group;
    if (!name) continue;

    const key = nameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    lines.push({
      wave: wave ?? lastWave,
      name,
      // A trainer rides in his trainee's van — none of his own.
      van: wave === TRAINER_WAVE ? "" : van,
      route,
      notes: [...labels, ...faults],
    });
  }

  return lines;
}

/**
 * A driver's wave tonight, off the session roster by driverId.
 *
 * Read off the roster rather than copied onto his entry, so a wave dispatch
 * corrects on the roster is corrected on every card at once. Null for a
 * driver who is not on the roster — one the closer added unannounced.
 */
export function waveFor(
  session: { roster: readonly { driverId: string; wave: string | null }[] },
  driverId: string,
): string | null {
  return session.roster.find((row) => row.driverId === driverId)?.wave ?? null;
}

/** What a driver's wave is being told tonight, or "". */
export function waveNoteFor(
  session: { waveNotes: Record<string, string> },
  wave: string | null | undefined,
): string {
  return (wave && session.waveNotes[wave]) || "";
}

/**
 * Roster names nobody has entered yet, each driver once.
 *
 * A driver counts as entered by his id or by his name, so a roster that
 * somehow holds him under a second id (a duplicate driver record) still shows
 * him once, not as a row and a dashed name side by side.
 */
export function rosterNotEntered<
  R extends { driverId: string; fullName: string },
>(roster: readonly R[], entries: readonly { driverId: string; fullName: string }[]): R[] {
  const ids = new Set(entries.map((entry) => entry.driverId));
  const names = new Set(entries.map((entry) => nameKey(entry.fullName)));
  const seen = new Set<string>();
  return roster.filter((row) => {
    const key = nameKey(row.fullName);
    if (ids.has(row.driverId) || names.has(key)) return false;
    if (seen.has(row.driverId) || seen.has(key)) return false;
    seen.add(row.driverId);
    seen.add(key);
    return true;
  });
}

/**
 * The dispatch sheet's flag a wave cell stands for. The sheet writes
 * "Trn/Resc" for its trainers — that is TRN, and ticks TRN only. A rescuer's
 * cell says "Resc" (or "RESC") on its own, and ticks RES. BUD ticks BUD.
 */
/**
 * The flag a wave bubble already says: TRN, RES or BUD. A card that shows the
 * bubble leaves that tag out — the same word twice on one line is noise.
 */
export function flagShownByWave(
  wave: string | null | undefined,
): "trn" | "res" | "bud" | null {
  if (wave === TRAINER_WAVE) return "trn";
  if (wave === RESCUE_WAVE) return "res";
  if (wave === BUD_WAVE) return "bud";
  return null;
}

export function flagsForWave(
  wave: string | null | undefined,
): { trn?: boolean; res?: boolean; bud?: boolean } {
  if (wave === TRAINER_WAVE) return { trn: true };
  if (wave === RESCUE_WAVE) return { res: true };
  if (wave === BUD_WAVE) return { bud: true };
  return {};
}
