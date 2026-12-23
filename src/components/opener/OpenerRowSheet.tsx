"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { LastDrivenBox, NextShiftNote, type LastDriven } from "@/components/opener/LastDriver";
import { VanSelect } from "@/components/opener/VanSelect";
import { WaveBubble } from "@/components/ui/WaveBubble";
import { lockScroll } from "@/lib/scrollLock";
import { useViewport } from "@/lib/viewport";
import { BUD_WAVE, TRAINER_WAVE, WAVE_CHOICES } from "@/lib/waves";
import type { PickableVan, VanOwners } from "@/lib/vanChoices";
import type { OpenerRow } from "@/lib/types";

type NoteFor = { driverId: string; fullName: string };

export type OpenerRowDraft = {
  wave: string | null;
  fullName: string;
  van: string;
  route: string;
  /** Only for a BUD — left out otherwise, which keeps whatever was there. */
  task?: string;
};

/**
 * Adding one driver, and correcting one — the same sheet, the same way the
 * repairs board's TaskSheet is. A bottom sheet on the laptop as well as the
 * phone, so it arrives from the same edge on both.
 *
 * Three things: the wave as a row of bubbles to tap (there are five, and a
 * dropdown would be a tap more for each), the name, and the van — a dropdown of
 * the vans free to give out (see VanSelect).
 */
export function OpenerRowSheet({
  row,
  vans,
  owners,
  nightKey,
  lastDriven,
  noteFor,
  onNote,
  onSave,
  onDelete,
  onClose,
}: {
  /** Null when this is a new driver. */
  row: OpenerRow | null;
  /** The vans database for the van dropdown; null when it cannot be read. */
  vans: readonly PickableVan[] | null;
  /** Who else on the list has each van. */
  owners: VanOwners;
  nightKey: string;
  /** Who had a van last, before today. */
  lastDriven: (van: string) => LastDriven;
  /** The note already waiting for a driver's next closing, or "". */
  noteFor: (driver: NoteFor) => string;
  onNote: (driver: NoteFor, text: string) => void;
  onSave: (draft: OpenerRowDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [wave, setWave] = useState<string | null>(row?.wave ?? null);
  const [fullName, setFullName] = useState(row?.fullName ?? "");
  const [van, setVan] = useState(row?.van ?? "");
  const [route, setRoute] = useState(row?.route ?? "");
  const [task, setTask] = useState(row?.task ?? "");
  /** The note being written for whoever had the van last, null when none is. */
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    // Straight into the name for a new driver; an existing one is usually
    // opened to change the van or the wave, so nothing grabs the keyboard.
    if (!row) nameField.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const unlockScroll = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlockScroll();
    };
  }, [onClose, row]);

  const viewport = useViewport();
  const panelStyle =
    viewport.height === null
      ? undefined
      : {
          bottom: viewport.inset,
          maxHeight:
            viewport.inset > 0
              ? viewport.height - 8
              : Math.round(viewport.height * 0.9),
        };

  const hasVan = wave !== TRAINER_WAVE && van.trim() !== "";
  const last = hasVan ? lastDriven(van) : null;
  /** Whoever had it last, for the note. */
  const about: NoteFor | null =
    last?.state === "found" ? { driverId: last.use.driverId, fullName: last.use.driver } : null;

  const ready = fullName.trim() !== "";
  const save = () => {
    // A note still open is kept too: Save changes is pressed for all of it.
    if (ready && about && noteDraft?.trim()) onNote(about, noteDraft);
    if (ready)
      onSave({
        wave,
        fullName: fullName.trim(),
        van: wave === TRAINER_WAVE ? "" : van.trim(),
        route: route.trim(),
        ...(wave === BUD_WAVE ? { task } : {}),
      });
  };

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/45"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={row ? `Edit ${row.fullName}` : "Add a name"}
        style={panelStyle}
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <form
          className="mx-auto w-full max-w-lg px-4 pb-6 pt-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 rounded-full bg-line-strong"
          />

          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[20px] font-bold leading-tight tracking-tight">
              {row ? "Edit driver" : "Add a name"}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint active:bg-sunken"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="size-5"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <fieldset className="mt-4">
            <legend className="text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Wave
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {WAVE_CHOICES.map((choice) => {
                const on = wave === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={on}
                    aria-label={`Wave ${choice}`}
                    onClick={() => setWave(on ? null : choice)}
                    className={`grid min-h-11 min-w-14 place-items-center rounded-xl border-2 px-1 transition-colors ${
                      on ? "border-ink" : "border-transparent"
                    }`}
                  >
                    <WaveBubble wave={choice} size="md" />
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label
            htmlFor="opener-name"
            className="mt-4 block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
          >
            Name
          </label>
          <input
            id="opener-name"
            ref={nameField}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            className={FIELD}
          />

          {/* What a BUD is doing instead of a route. */}
          {wave === BUD_WAVE ? (
            <>
              <label
                htmlFor="opener-task"
                className="mt-4 block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
              >
                Task
              </label>
              <textarea
                id="opener-task"
                value={task}
                onChange={(event) => setTask(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    save();
                  }
                }}
                rows={2}
                maxLength={140}
                placeholder="Shuttle vans, help with launch"
                className="mt-1.5 w-full resize-none rounded-xl border border-task-line bg-task-soft px-3.5 py-3 text-[16px] font-medium leading-snug text-task outline-none transition-colors placeholder:text-task/60 focus:border-task"
              />
            </>
          ) : null}

          {/* A trainer rides in his trainee's van — no van of his own. */}
          {wave === TRAINER_WAVE ? null : (
            <>
              <div className="mt-4 flex items-start gap-2.5">
              <div className={last ? "w-[10.25rem] shrink-0 sm:w-1/2" : "w-full"}>
              <label
                htmlFor="opener-van"
                className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
              >
                Van
              </label>
              <VanSelect
                id="opener-van"
                value={van}
                vans={vans}
                owners={owners}
                driver={fullName.trim()}
                variant="field"
                onChange={(next) => {
                  setVan(next);
                  // Another van, another driver: not a note for this one.
                  setNoteDraft(null);
                }}
              />
              </div>
              {last ? (
                <div className="min-w-0 flex-1">
                  <p className="whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                    Last driver
                  </p>
                  <LastDrivenBox last={last} nightKey={nightKey} />
                </div>
              ) : null}
              </div>
              {about ? (
                <NextShiftNote
                  driver={about.fullName}
                  waiting={noteFor(about)}
                  draft={noteDraft}
                  onDraft={setNoteDraft}
                  onSave={(text) => {
                    onNote(about, text);
                    setNoteDraft(null);
                  }}
                />
              ) : null}
            </>
          )}

          <label
            htmlFor="opener-route"
            className="mt-4 block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
          >
            Route
          </label>
          <input
            id="opener-route"
            value={route}
            onChange={(event) => setRoute(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="CX61"
            className={`${FIELD} tnum font-mono`}
          />

          <div className="mt-5 flex gap-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={!ready}
              className="min-h-14 flex-1 text-[16px]"
            >
              {row ? "Save changes" : "Add to the list"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={onClose}
              className="min-h-14"
            >
              Cancel
            </Button>
          </div>

          {onDelete ? (
            <div className="mt-5 border-t border-line pt-4">
              {confirming ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] font-medium text-ink-muted">
                    Take {row?.fullName || "this driver"} off the list?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onDelete}
                      className="min-h-11 rounded-lg border border-overdue-line bg-overdue-soft px-3.5 text-[13px] font-bold text-overdue transition-colors active:brightness-[0.97]"
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      className="min-h-11 rounded-lg px-3.5 text-[13px] font-semibold text-ink-muted"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="min-h-11 text-[13px] font-semibold text-ink-faint transition-colors hover:text-overdue"
                >
                  Remove from the list
                </button>
              )}
            </div>
          ) : null}
        </form>
      </div>
    </div>,
    document.body,
  );
}

const FIELD =
  "mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand";
