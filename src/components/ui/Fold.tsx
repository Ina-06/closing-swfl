"use client";

import { useId, useState } from "react";

/**
 * Something set up once and changed rarely, folded away: one quiet line of
 * text with its count and a small arrow, and the form in a card underneath.
 *
 * The one look for every part of a form that opens and closes: the workshops,
 * the registration emails, a van's extra details. A new one uses this rather
 * than drawing its own.
 */
export function Fold({
  label,
  count,
  note,
  card = true,
  startsOpen = false,
  className = "",
  action,
  children,
}: {
  label: string;
  /** After the label: "Workshops · 3". */
  count?: number | string;
  /** Beside it while folded: what is inside, or what is still missing. */
  note?: React.ReactNode;
  /** False inside a form that is a card already. */
  card?: boolean;
  startsOpen?: boolean;
  className?: string;
  /** A small button at the far end of the line, for the whole list inside. */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-controls={id}
        className="-my-1.5 flex min-h-10 max-w-full items-center gap-1 rounded-lg px-1 text-left text-[13px] leading-snug text-ink-muted transition-colors hover:text-ink"
      >
        <span className="min-w-0">
          {label}
          {count === undefined ? null : ` · ${count}`}
          {note ? <> · {note}</> : null}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`size-4 shrink-0 text-ink-faint transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        >
          <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {action}
      </div>
      {open ? (
        <div
          id={id}
          className={`animate-fade mt-2.5 ${card ? "rounded-xl border border-line bg-surface p-3" : ""}`}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
