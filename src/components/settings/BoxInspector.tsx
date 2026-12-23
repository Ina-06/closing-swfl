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
  onShift,
  onRemove,
  onClose,
}: {
  box: FormBox;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<FormBox>) => void;
  onShift: (by: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const isNew = useRef(box.label === "");

  // A box just added has no name yet, so the keyboard is what comes next.
  useEffect(() => {
    if (isNew.current) field.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div
      ref={panel}
      role="group"
      aria-label={`Change ${box.label || "the new box"}`}
      className="mt-3 scroll-mb-4 rounded-2xl border border-brand-line bg-surface p-4"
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

      <div className="mt-4 grid grid-cols-2 gap-4">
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
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button className="min-h-11" variant="secondary" disabled={first} onClick={() => onShift(-1)}>
          Move earlier
        </Button>
        <Button className="min-h-11" variant="secondary" disabled={last} onClick={() => onShift(1)}>
          Move later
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
