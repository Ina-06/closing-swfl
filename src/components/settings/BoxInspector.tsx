"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { MAX_BOX_LABEL, type BoxWidth, type FormBox } from "@/lib/formBoxes";

/**
 * The box that was tapped: its name, its size, its place, and taking it off.
 *
 * Everything the finger can do on the grid can be done here with buttons, for a
 * keyboard, a screen reader, or a thumb that is not in the mood to drag.
 */
export function BoxInspector({
  box,
  first,
  last,
  onChange,
  above,
  onShift,
  onCross,
  onRemove,
  onClose,
}: {
  box: FormBox;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<FormBox>) => void;
  /** Which side of Van issues it is on. */
  above: boolean;
  onShift: (by: -1 | 1) => void;
  /** To the other side of Van issues. */
  onCross: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const isNew = useRef(box.label === "");

  // A box just added has no name yet, so the keyboard is what comes next.
  useEffect(() => {
    if (isNew.current) field.current?.focus({ preventScroll: true });
    // This rests over the bottom of the form, so the box it is about is
    // brought up from behind it.
    const tile = document.querySelector(`li[data-box="${box.id}"]`);
    const top = panel.current?.getBoundingClientRect().top ?? 0;
    if (tile && tile.getBoundingClientRect().bottom > top - 8) {
      window.scrollBy(0, tile.getBoundingClientRect().top - 140);
    }
    // Once, for the box it opened on: it is keyed by box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={panel}
      role="group"
      aria-label={`Change ${box.label || "the new box"}`}
      className="sticky bottom-3 z-10 mt-3 max-h-[calc(100dvh-15rem)] overflow-y-auto overscroll-contain rounded-2xl border border-brand-line bg-surface p-4 shadow-[0_8px_24px_rgb(14_20_25/0.16)]"
    >
      <label htmlFor="box-label" className="text-[13px] font-semibold text-ink-muted">
        Name
      </label>
      <input
        id="box-label"
        ref={field}
        value={box.label}
        maxLength={MAX_BOX_LABEL}
        onChange={(event) => onChange({ label: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        placeholder="Snow Brush"
        autoComplete="off"
        enterKeyHint="done"
        className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-surface px-3.5 text-[16px] font-semibold text-ink outline-none transition-colors placeholder:font-normal placeholder:text-ink-faint focus:border-brand"
      />

      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-ink-muted">Width</p>
          <Segmented<"1" | "2" | "3">
            fill
            ariaLabel="Width in columns"
            tone="brand"
            value={String(box.width) as "1" | "2" | "3"}
            onChange={(width) => onChange({ width: Number(width) as BoxWidth })}
            options={[
              { key: "1", label: "1" },
              { key: "2", label: "2" },
              { key: "3", label: "3" },
            ]}
          />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-ink-muted">Height</p>
          <Segmented<"normal" | "tall">
            fill
            ariaLabel="Height"
            tone="brand"
            value={box.tall ? "tall" : "normal"}
            onChange={(height) => onChange({ tall: height === "tall" })}
            options={[
              { key: "normal", label: "Normal" },
              { key: "tall", label: "Tall" },
            ]}
          />
        </div>
        <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:block">
          <p id="box-track" className="text-[13px] font-semibold text-ink-muted sm:mb-1.5">
            Trackable
          </p>
          <Segmented<"no" | "yes">
            ariaLabelledBy="box-track"
            tone="brand"
            value={box.track ? "yes" : "no"}
            onChange={(track) => onChange({ track: track === "yes" })}
            options={[
              { key: "no", label: "Off" },
              { key: "yes", label: "On" },
            ]}
          />
        </div>
      </div>

      {box.track ? (
        <p className="mt-2 text-[13px] leading-snug text-ink-muted">
          Yes 7 shifts in a row hides it from that DA’s form for a week and counts as yes.
        </p>
      ) : null}

      {box.id === "fuel" || box.id === "key" ? (
        <p className="mt-2 text-[13px] leading-snug text-ink-muted">
          Crossing this one writes &ldquo;{box.id === "fuel" ? "No fuel" : "No key"}&rdquo; in Van
          issues, whatever it is called.
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button className="min-h-11" variant="secondary" disabled={first} onClick={() => onShift(-1)}>
          Move earlier
        </Button>
        <Button className="min-h-11" variant="secondary" disabled={last} onClick={() => onShift(1)}>
          Move later
        </Button>
        <Button className="col-span-2 min-h-11" variant="secondary" onClick={onCross}>
          {above ? "Move below Van issues" : "Move above Van issues"}
        </Button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onRemove}
          className="min-h-11 rounded-lg px-1 text-[14px] font-semibold text-overdue"
        >
          Remove this box
        </button>
        <Button className="min-h-11" variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
