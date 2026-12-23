"use client";

import { isOldEdit } from "@/lib/timeEdits";
import type { TimeEdit } from "@/lib/types";

/**
 * A driver's time edits on his sheet, each with the button that finishes it.
 *
 * The closer tells him what to fix and he fixes it standing there; the tap says
 * so. It goes green and stays for the rest of the night, so a wrong tap can be
 * taken back, and is gone tomorrow. One nobody taps is here again next time he
 * works.
 *
 * Mono with its breaks kept: it is pasted out of a payroll system and half of
 * it is clock times.
 */
export function TimeEditList({
  edits,
  onSubmitted,
}: {
  edits: readonly TimeEdit[];
  onSubmitted: (edit: TimeEdit, submitted: boolean) => void;
}) {
  return (
    <ul className="space-y-2">
      {edits.map((edit) => (
        <li
          key={edit.id}
          className={`rounded-lg border p-2.5 ${
            edit.submitted
              ? "border-arrived-line bg-arrived-soft text-arrived"
              : "border-bud-line bg-bud-soft text-bud"
          }`}
        >
          <p className="whitespace-pre-line break-words font-mono text-[14px] leading-relaxed">
            {edit.text}
          </p>
          {isOldEdit(edit) ? null : edit.submitted ? (
            <div className="mt-2 flex min-h-11 items-center justify-between gap-3">
              <span className="text-[14px] font-bold">✓ Submitted</span>
              <button
                type="button"
                onClick={() => onSubmitted(edit, false)}
                className="min-h-11 rounded-lg px-3 text-[14px] font-semibold underline underline-offset-2"
              >
                Undo
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onSubmitted(edit, true)}
              className="mt-2 min-h-11 w-full rounded-lg border border-bud bg-surface px-3 text-[14px] font-bold text-bud transition-colors active:bg-bud-soft"
            >
              Mark submitted
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
