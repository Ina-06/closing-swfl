"use client";

import { useMemo, useState } from "react";
import { openEditText, timeEditTargets } from "@/lib/timeEdits";
import type { Entry, Session, TimeEdit } from "@/lib/types";

/**
 * Open time edits against drivers who are not on the sheet yet.
 *
 * Every driver who has a row carries his own in the Time edit column of the
 * table below. This is the remainder: HR writes hours before the wave is back,
 * and a driver nobody has heard from has no row for the column to sit on.
 *
 * Folded until somebody asks for it. The count is what the dispatcher needs in
 * passing; the text itself pushed the whole sheet down the screen.
 *
 * Nothing at all when there are none, which is most of the time.
 */
export function TimeEdits({
  session,
  edits,
  entries,
}: {
  session: Session;
  edits: readonly TimeEdit[];
  entries: Entry[];
}) {
  const [open, setOpen] = useState(false);
  const waiting = useMemo(
    () =>
      timeEditTargets(session, entries)
        .filter((row) => !row.entered)
        .map((row) => ({ ...row, text: openEditText(edits, row.driverId) }))
        .filter((row) => row.text !== ""),
    [session, edits, entries],
  );

  if (waiting.length === 0) return null;

  return (
    <section className="overflow-hidden rounded-xl border border-bud-line bg-bud-soft/40">
      <h2>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="waiting-time-edits"
          className="flex min-h-12 w-full items-center gap-2 px-5 py-2.5 text-left text-bud transition-colors hover:bg-bud-soft"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            aria-hidden="true"
          >
            <path d="M9 5l7 7-7 7" />
          </svg>
          <span className="flex-1 text-[13px] font-semibold">
            Time edits · {waiting.length} not on the sheet yet
          </span>
          <span className="text-[12px] font-semibold">{open ? "Hide" : "Show"}</span>
        </button>
      </h2>

      {open ? (
        <div id="waiting-time-edits" className="border-t border-bud-line px-5 py-4">
          <p className="text-[12px] text-ink-muted">
            These move onto the row when you enter him.
          </p>
          <dl className="mt-3 space-y-2.5">
            {waiting.map((row) => (
              <div
                key={row.driverId}
                className="grid gap-x-4 gap-y-1 sm:grid-cols-[13rem_1fr]"
              >
                <dt className="text-[14px] font-semibold text-ink">
                  {row.fullName}
                </dt>
                {/* Verbatim, breaks and all. Two lines of a timecard run
                    together into one is a different set of hours. */}
                <dd className="whitespace-pre-line font-mono text-[13px] leading-relaxed text-ink">
                  {row.text}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </section>
  );
}
