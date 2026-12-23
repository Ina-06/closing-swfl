"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { dayLabel, DAYS_BACK, type VanUse } from "@/lib/lastVans";

/** Whose van it was, as the form needs it. */
export type LastDriven =
  | { state: "loading" }
  | { state: "error" }
  | { state: "nobody" }
  | { state: "found"; use: VanUse };

/** Beside the van: who drove it last, and when. The same height as the field. */
export function LastDrivenBox({ last, nightKey }: { last: LastDriven; nightKey: string }) {
  return (
    <div
      role="status"
      className="mt-1.5 flex min-h-[50px] flex-col justify-center rounded-xl bg-sunken px-3.5 py-1.5"
    >
      {last.state === "found" ? (
        <>
          <span className="break-words text-[14px] font-semibold leading-tight text-ink">
            {last.use.driver}
          </span>
          <span className="mt-0.5 text-[12px] leading-tight text-ink-muted">
            {dayLabel(last.use.nightKey, nightKey)}
          </span>
        </>
      ) : (
        <span className="text-[13px] leading-tight text-ink-muted">
          {last.state === "loading"
            ? "Checking…"
            : last.state === "error"
              ? "Could not check. Look at the signal."
              : `Nobody in the last ${DAYS_BACK} days`}
        </span>
      )}
    </div>
  );
}

/**
 * A note for whoever had the van last, kept until their next closing.
 *
 * `draft` is null while nobody is writing. It lives in the form, so pressing
 * Save changes with a note half written keeps the note as well.
 */
export function NextShiftNote({
  driver,
  waiting,
  draft,
  onDraft,
  onSave,
}: {
  driver: string;
  /** The note already waiting for this driver, or "". */
  waiting: string;
  draft: string | null;
  onDraft: (draft: string | null) => void;
  onSave: (text: string) => void;
}) {
  const id = useId();

  if (draft === null) {
    return (
      <div className="mt-3">
        {waiting ? (
          <p className="mb-2 whitespace-pre-wrap break-words rounded-xl border border-warn-line bg-warn-soft px-3.5 py-2.5 text-[14px] leading-snug text-warn">
            <span className="block text-[12px] font-semibold">
              Waiting for {driver}&rsquo;s next closing
            </span>
            {waiting}
          </p>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={() => onDraft(waiting)}
          className="w-full"
        >
          {waiting ? "Edit note" : `Add note for ${driver}`}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <label
        htmlFor={id}
        className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
      >
        Note for {driver}
      </label>
      <textarea
        id={id}
        value={draft}
        autoFocus
        onChange={(event) => onDraft(event.target.value)}
        rows={2}
        maxLength={500}
        placeholder="Check the coolant before you leave the van"
        className="mt-1.5 w-full resize-none rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />
      <p className="mt-1 text-[13px] leading-snug text-ink-muted">
        The closer sees it the next time {driver} works.
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          disabled={!draft.trim() && !waiting}
          onClick={() => onSave(draft)}
          className="flex-1"
        >
          {!draft.trim() && waiting ? "Remove note" : "Save note"}
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={() => onDraft(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
