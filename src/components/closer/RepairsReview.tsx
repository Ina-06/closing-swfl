"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { CodeChip } from "@/components/ui/CodeChip";
import { Dropdown } from "@/components/ui/Dropdown";
import { TickBox } from "@/components/ui/TickBox";
import { useWorkshops } from "@/lib/db/dealership";
import { matchKeyFor, MT_CODE, splitCode, withCode, type NewRepair } from "@/lib/repairs";

/** Picked to take a job back off somebody. */
const NOBODY = "-";

/**
 * Tonight's new repairs, before End Day sends them to Fleet.
 *
 * Tick a few, say whose they are, and the abbreviation goes on the front of
 * each: "MT - RT.112 - No fuel", the way Fleet has always written it. Skip
 * sends them as they are. Closing this leaves the night open.
 */
export function RepairsReview({
  repairs,
  onSend,
  onClose,
}: {
  repairs: readonly NewRepair[];
  onSend: (repairs: NewRepair[]) => void;
  onClose: () => void;
}) {
  const { list, people, codes } = useWorkshops();
  const [assigned, setAssigned] = useState<ReadonlyMap<string, string>>(new Map());
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const all = ticked.size === repairs.length;

  function toggle(key: string) {
    setTicked((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function assign(code: string) {
    if (!code || ticked.size === 0) return;
    setAssigned((was) => {
      const next = new Map(was);
      for (const key of ticked) next.set(key, code === NOBODY ? "" : code);
      return next;
    });
    setTicked(new Set());
  }

  function send() {
    onSend(
      repairs.map((repair) => {
        const code = assigned.get(repair.matchKey);
        if (code === undefined) return repair;
        const title = withCode(repair.title, code, codes);
        return { ...repair, title, matchKey: matchKeyFor(title) };
      }),
    );
  }

  const count = `${repairs.length} ${repairs.length === 1 ? "repair" : "repairs"}`;

  return (
    <BottomSheet
      title={`${count} going to Fleet`}
      hint="Tick the ones that go together and pick who does them, or skip."
      onClose={onClose}
    >
      <div className="mt-4 flex min-h-10 items-center justify-between gap-3">
        <p className="tnum text-[13px] font-semibold text-ink-muted" aria-live="polite">
          {ticked.size} ticked
        </p>
        <Button
          variant="ghost"
          onClick={() =>
            setTicked(all ? new Set() : new Set(repairs.map((repair) => repair.matchKey)))
          }
        >
          {all ? "Untick all" : "Tick all"}
        </Button>
      </div>

      <ul className="mt-1 max-h-[38dvh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line">
        {repairs.map((repair) => {
          const own = splitCode(repair.title, codes);
          const code = assigned.get(repair.matchKey) ?? own.code;
          const on = ticked.has(repair.matchKey);
          return (
            <li key={repair.matchKey}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(repair.matchKey)}
                className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-sunken"
              >
                <TickBox on={on} />
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-ink">
                  {own.rest}
                </span>
                {code ? <CodeChip code={code} /> : null}
              </button>
            </li>
          );
        })}
      </ul>

      <label htmlFor="repairs-assign" className="mt-4 block text-[13px] font-semibold text-ink-muted">
        Assign to
      </label>
      <div className="mt-1.5">
        <Dropdown
          id="repairs-assign"
          size="lg"
          value=""
          empty={ticked.size === 0 ? "Tick repairs first" : `Pick who does ${ticked.size === 1 ? "it" : `these ${ticked.size}`}`}
          disabled={ticked.size === 0}
          onChange={assign}
          options={[
            { value: MT_CODE, label: `${MT_CODE} · Our maintenance team` },
            ...[...list, ...people]
              .filter((each) => each.code)
              .map(({ name, code }) => ({ value: code, label: `${code} · ${name}` })),
            { value: NOBODY, label: "Nobody yet" },
          ]}
        />
      </div>

      <div className="mt-5 flex gap-2">
        <Button variant="arrived" size="lg" onClick={send} className="min-h-14 flex-1 text-[16px]">
          Send and close the night
        </Button>
        <Button size="lg" onClick={() => onSend([...repairs])} className="min-h-14">
          Skip
        </Button>
      </div>
    </BottomSheet>
  );
}
