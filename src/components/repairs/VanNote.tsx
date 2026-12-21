"use client";

import { useState } from "react";

/**
 * A van's PM / recall note — "usable, but the oil change is due", "recall
 * letter came in". The van keeps its status; the note puts it under PM/Recall
 * as well, and warns the opener when he hands it out.
 *
 * One note a van. The Fleet login and the closer add, change and clear it.
 */

/** "+ Note", or "Note" once there is one. Smaller than Edit, still a thumb's width. */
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
      aria-label={note ? `Change the note on ${van}` : `Add a note to ${van}`}
      className={`min-h-8 shrink-0 rounded-md border px-2.5 text-[12px] font-semibold transition-colors ${
        note
          ? "border-warn-line bg-warn-soft text-warn hover:brightness-[0.98]"
          : "border-line text-ink-muted hover:bg-sunken hover:text-ink"
      }`}
    >
      {note ? "Note" : "+ Note"}
    </button>
  );
}

/** The small badge beside the status chip. */
export function PmBadge() {
  return (
    <span className="inline-flex min-h-6 items-center whitespace-nowrap rounded-md border border-warn-line bg-warn-soft px-1.5 text-[11px] font-bold text-warn">
      PM/Recall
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
      <span className="shrink-0 font-semibold text-warn">PM/Recall:</span>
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
        PM / recall note for {van}
      </label>
      <textarea
        id={`${idPrefix}-note`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={NOTE_MAX}
        rows={2}
        autoFocus
        placeholder="e.g. Usable — oil change due, recall letter came in"
        className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-warn md:text-[14px]"
      />
      <p className="text-[12px] text-ink-muted">
        The van keeps its status and can still go out — it is listed under PM/Recall and Issam is warned when he gives it out.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          className="min-h-10 rounded-lg border border-warn-line bg-surface px-4 text-[13px] font-bold text-warn transition-[filter] active:brightness-[0.97]"
        >
          Save note
        </button>
        {note ? (
          <button
            type="button"
            onClick={() => onSave("")}
            className="min-h-10 rounded-lg px-3 text-[13px] font-semibold text-overdue hover:underline"
          >
            Clear note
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
