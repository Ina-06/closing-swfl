"use client";

import { useState } from "react";

/**
 * A van's recall note — "usable, but the recall letter came in". The van keeps
 * its status; the note puts it under Recall
 * as well, and warns the opener when he hands it out.
 *
 * One note a van. The Fleet login and the closer add, change and clear it.
 */

/** The small buttons on a van's row. */
export const ROW_BUTTON =
  "min-h-10 shrink-0 whitespace-nowrap rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink-faint hover:bg-sunken active:bg-sunken";

/** "+ Recall", or "Recall" once there is one. */
export function NoteButton({
  van,
  note,
  onClick,
}: {
  van: string;
  note: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={note ? `Change the recall on ${van}` : `Add a recall to ${van}`}
      className={
        note
          ? "min-h-10 shrink-0 whitespace-nowrap rounded-lg border border-warn-line bg-warn-soft px-3 text-[13px] font-semibold text-warn transition-[filter] hover:brightness-[0.98]"
          : ROW_BUTTON
      }
    >
      {note ? "Recall" : "+ Recall"}
    </button>
  );
}

/** The small badge beside the status chip. */
export function PmBadge() {
  return (
    <span className="inline-flex min-h-6 items-center whitespace-nowrap rounded-md border border-warn-line bg-warn-soft px-1.5 text-[11px] font-bold text-warn">
      Recall
    </span>
  );
}

/** The van is away at the dealership, whatever its status. */
export function DealershipTag() {
  return (
    <span className="inline-flex min-h-8 items-center whitespace-nowrap rounded-lg border border-line-strong bg-surface px-2.5 text-[12px] font-bold text-ink">
      Dealership
    </span>
  );
}

/** The note itself, soft yellow, on a row. */
export function NoteLine({ note, className = "" }: { note: string; className?: string }) {
  if (!note) return null;
  return (
    <p
      className={`flex items-start gap-1.5 rounded-lg border border-warn-line bg-warn-soft px-2.5 py-1.5 text-[13px] leading-snug ${className}`}
    >
      <span className="shrink-0 font-semibold text-warn">Recall:</span>
      <span className="min-w-0 break-words text-ink">{note}</span>
    </p>
  );
}

export const NOTE_MAX = 300;

/** Add, change or clear the note, inline under the row. */
export function NoteEditor({
  idPrefix,
  van,
  note,
  onSave,
  onCancel,
}: {
  idPrefix: string;
  van: string;
  note: string;
  /** "" clears the note. */
  onSave: (note: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(note);
  const trimmed = text.trim();
  const changed = trimmed !== note;

  return (
    <form
      className="space-y-2 rounded-lg border border-warn-line bg-warn-soft/60 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!changed) return onCancel();
        onSave(trimmed);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <label htmlFor={`${idPrefix}-note`} className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-warn">
        Recall on {van}
      </label>
      <textarea
        id={`${idPrefix}-note`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={NOTE_MAX}
        rows={2}
        autoFocus
        placeholder="e.g. Usable — recall letter came in, airbag"
        className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-warn md:text-[14px]"
      />
      <p className="text-[12px] text-ink-muted">
        The van keeps its status and can still go out — it is listed under Recall and Issam is warned when he gives it out.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          className="min-h-10 rounded-lg border border-warn-line bg-surface px-4 text-[13px] font-bold text-warn transition-[filter] active:brightness-[0.97]"
        >
          Save recall
        </button>
        {note ? (
          <button
            type="button"
            onClick={() => onSave("")}
            className="min-h-10 rounded-lg px-3 text-[13px] font-semibold text-overdue hover:underline"
          >
            Clear recall
          </button>
        ) : null}
        <button
          type="button"
          onClick={onCancel}
          className="ml-auto min-h-10 rounded-lg px-3 text-[13px] font-semibold text-ink-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
