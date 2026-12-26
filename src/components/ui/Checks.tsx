import { useEffect, useRef } from "react";
import { boxLetters, boxValue, type FormLayout } from "@/lib/formBoxes";
import type { Entry } from "@/lib/types";

/**
 * The things that have to come back with the van, and the walk round it.
 *
 * Three states, not two. "Not looked at yet" is real information at 11pm with
 * six vans still out, and it must not read the same as "checked, and it is
 * missing". So the control cycles unchecked → yes → no → unchecked, and the
 * glyph carries the state as well as the colour.
 */
export type Check = boolean | null;

function next(value: Check): Check {
  if (value === null) return true;
  if (value === true) return false;
  return null;
}

/**
 * What the next tap makes it, counted from the last tap and not from what is on
 * screen: the second of two quick taps can land before the first has shown.
 */
function useCycle(value: Check, onChange: (next: Check) => void) {
  const last = useRef(value);
  useEffect(() => {
    last.current = value;
  }, [value]);
  return () => {
    last.current = next(last.current);
    onChange(last.current);
  };
}

const GLYPH: Record<string, string> = {
  null: "–",
  true: "✓",
  false: "✕",
};

const WORD: Record<string, string> = {
  null: "not checked yet",
  true: "back",
  false: "missing",
};

const TONE: Record<string, string> = {
  null: "border-line bg-surface text-ink-faint",
  true: "border-arrived-line bg-arrived-soft text-arrived",
  false: "border-overdue-line bg-overdue-soft text-overdue",
};

export function CheckCycle({
  label,
  value,
  onChange,
  disabled = false,
  className = "",
}: {
  label: string;
  value: Check;
  onChange: (next: Check) => void;
  disabled?: boolean;
  /** For the odd tile out — see the grid in ArrivalSheet. */
  className?: string;
}) {
  const state = String(value);
  const tap = useCycle(value, onChange);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={tap}
      aria-label={`${label} — ${WORD[state]}. Tap to change.`}
      className={`flex min-h-[74px] flex-col items-center justify-center gap-1 rounded-xl border transition-colors active:brightness-[0.97] disabled:opacity-55 ${TONE[state]} ${className}`}
    >
      <span aria-hidden="true" className="text-[24px] font-bold leading-none">
        {GLYPH[state]}
      </span>
      {/* Names, at a size that can be read at arm's length in a dark yard.
          They were 10px and the closer could not pick "Bungees" out from "Lights"
          without stopping to look, which is the whole job of the label.
          Barely tracked and allowed two lines instead, because some of these
          run to two words — "Mobile + Off", "Ankle Boots" — and have to break
          inside a tile a thumb-width across without touching the sides, and
          the tile is tall enough for it to. */}
      <span className="px-1 text-center text-[13px] font-bold uppercase leading-[1.15] tracking-[0.01em]">
        {label}
      </span>
    </button>
  );
}

/**
 * The same three states, across the width of the sheet.
 *
 * For a check that is not one of the tiles — one that decides what the rest of
 * the screen shows rather than recording something that came back with the van.
 * It gets its own row because it is a gate, and because the answer is the point:
 * "None" and "Not checked yet" are two different nights, and neither of them
 * fits under a glyph in a tile a thumb-width across.
 *
 * The words are the caller's, since the tiles' "back / missing" says nothing
 * about a van. The cycle, the glyphs and the colours are shared with them, so a
 * green tick means the same thing everywhere on the screen.
 */
export function CheckBar({
  label,
  words,
  value,
  onChange,
}: {
  /** For the screen reader. What is on screen is the state, not the name. */
  label: string;
  /** Keyed by state: what this control means when it is grey, green and red. */
  words: Record<string, string>;
  value: Check;
  onChange: (next: Check) => void;
}) {
  const state = String(value);
  const tap = useCycle(value, onChange);

  return (
    <button
      type="button"
      onClick={tap}
      aria-label={`${label} — ${words[state]}. Tap to change.`}
      className={`flex min-h-16 w-full items-center gap-3 rounded-xl border px-4 text-left transition-colors active:brightness-[0.97] ${TONE[state]}`}
    >
      <span aria-hidden="true" className="text-[26px] font-bold leading-none">
        {GLYPH[state]}
      </span>
      <span className="text-[16px] font-bold uppercase tracking-[0.06em]">
        {words[state]}
      </span>
    </button>
  );
}

/**
 * The same states, read-only and small enough for a table row.
 *
 * The dispatcher cannot write these — the rules see to that — so on their
 * screen this is a row of status lights, not controls someone switched off.
 * It takes the whole entry rather than a prop each, so the order can only ever
 * be the form's: the boxes above Van issues first, the ones below on the next
 * line.
 */
export function CheckChips({ entry, form }: { entry: Entry; form: FormLayout }) {
  // Twelve to a line is what the column on a laptop has room for.
  const rows = [form.above, form.below].flatMap((side) =>
    Array.from({ length: Math.ceil(side.length / 12) }, (_, line) =>
      side.slice(line * 12, line * 12 + 12),
    ),
  );
  return (
    <span className="flex flex-col gap-0.5">
      {rows.map((boxes) => (
        <ChipRow
          key={boxes[0].id}
          chips={boxes.map((box) => ({
            key: box.id,
            label: box.label,
            letter: boxLetters(box),
            value: boxValue(entry, box.id),
          }))}
        />
      ))}
    </span>
  );
}

function ChipRow({
  chips,
}: {
  chips: { key: string; label: string; letter: string; value: Check }[];
}) {
  return (
    /* gap-0.5 rather than gap-1: twelve boxes and eleven gaps have to clear
       the column on a laptop, and a pixel of air between them is enough — they
       already carry their own borders. */
    <span className="flex gap-0.5">
      {chips.map(({ key, label, letter, value }) => {
        const state = String(value);

        return (
          <span
            key={key}
            title={`${label} — ${WORD[state]}`}
            className={`grid size-5 shrink-0 place-items-center rounded-md border text-[10px] font-bold ${TONE[state]}`}
          >
            {value === null ? letter : GLYPH[state]}
          </span>
        );
      })}
    </span>
  );
}
