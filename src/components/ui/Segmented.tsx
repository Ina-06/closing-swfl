"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";

/**
 * Every one-of-several choice in the app — the Fleet tabs, the sorts, the
 * with-us filters — as one control.
 *
 * One track, one coloured pill behind the labels. Picking another option
 * slides that pill across to it rather than switching one button off and
 * another on, so the eye follows the choice instead of hunting for it. Each
 * screen keeps its own colour: orange on Fleet, blue on the closer, ink on the
 * dispatcher's and opener's sorts.
 *
 * The pill is positioned from the chosen button's own box, measured after
 * layout and again whenever anything inside resizes (a count going from 9 to
 * 10, a phone turning sideways), and only its transform and size animate. It
 * lands without moving on the first paint, so a screen never opens with a
 * pill flying in from the left.
 */

export type SegmentTone = "caution" | "brand" | "ink" | "arrived" | "neutral";

/** The pill. A shadow under every tone, so it sits on the track rather than in it. */
const THUMB: Record<SegmentTone, string> = {
  caution:
    "bg-caution-soft shadow-[inset_0_0_0_1px_var(--color-caution-line),0_1px_2px_rgb(189_65_8/0.12)]",
  brand: "bg-brand shadow-[0_1px_3px_rgb(45_84_224/0.35)]",
  ink: "bg-ink shadow-[0_1px_3px_rgb(14_20_25/0.3)]",
  arrived:
    "bg-arrived-soft shadow-[inset_0_0_0_1px_var(--color-arrived-line),0_1px_2px_rgb(11_138_92/0.12)]",
  neutral:
    "bg-sunken shadow-[inset_0_0_0_1px_var(--color-line-strong),0_1px_2px_rgb(14_20_25/0.08)]",
};

/** The chosen label, on its pill. */
const ON_TEXT: Record<SegmentTone, string> = {
  caution: "text-caution",
  brand: "text-ink-inverse",
  ink: "text-ink-inverse",
  arrived: "text-arrived",
  neutral: "text-ink",
};

const SIZES = {
  /** Laptop-first sort rows: still 40px under a thumb, 32px with a mouse. */
  sm: "min-h-10 px-3 text-[12px] sm:min-h-8",
  md: "min-h-11 px-3.5 text-[13px]",
  /** Thumb-sized but narrow, for a phone row with four options and a heading. */
  compact: "min-h-11 px-2.5 text-[12px] max-[380px]:px-2 [&>span+span]:-ml-0.5",
  /** Label over count, for the Fleet tabs. */
  lg: "min-h-12 px-1 text-[13px] md:text-[14px]",
} as const;

export type SegmentOption<K extends string> = {
  key: K;
  label: ReactNode;
  /** A number (or short phrase) after the label, or under it when stacked. */
  count?: ReactNode;
  /** Read out instead of the visible label. */
  ariaLabel?: string;
  title?: string;
  /** This option's own pill colour, e.g. green Yes, amber Issue, grey No. */
  tone?: SegmentTone;
};

export function Segmented<K extends string>({
  options,
  value,
  onChange,
  tone = "ink",
  role = "radiogroup",
  size = "md",
  fill = false,
  phoneColumns,
  scroll = false,
  stacked = false,
  ariaLabel,
  ariaLabelledBy,
  className = "",
}: {
  options: readonly SegmentOption<K>[];
  /** Null shows no pill at all — nothing chosen yet. */
  value: K | null;
  onChange: (key: K) => void;
  tone?: SegmentTone;
  role?: "tablist" | "radiogroup";
  size?: keyof typeof SIZES;
  /** Equal-width options filling the row. */
  fill?: boolean;
  /** With `fill`: how many to a line on a phone, when they do not all fit on one. */
  phoneColumns?: number;
  /** Scroll sideways rather than wrap, for a row that can outgrow a phone. */
  scroll?: boolean;
  /** Count under the label rather than beside it. */
  stacked?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const buttons = useRef(new Map<K, HTMLButtonElement>());
  /** False until the pill has been placed once, without animating. */
  const placed = useRef(false);

  const active = options.find((option) => option.key === value) ?? null;
  const activeTone = active?.tone ?? tone;

  const place = useCallback(() => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    const button = value === null ? undefined : buttons.current.get(value);
    if (!button) {
      thumb.style.opacity = "0";
      return;
    }
    if (!placed.current) thumb.style.transition = "none";
    thumb.style.opacity = "1";
    thumb.style.width = `${button.offsetWidth}px`;
    thumb.style.height = `${button.offsetHeight}px`;
    thumb.style.transform = `translate(${button.offsetLeft}px, ${button.offsetTop}px)`;
    if (!placed.current) {
      // Commit the jump, then hand the transition back to the stylesheet.
      void thumb.offsetWidth;
      thumb.style.transition = "";
      placed.current = true;
    }
  }, [value]);

  useLayoutEffect(() => {
    place();
  }, [place, options]);

  // Anything inside changing size moves the pill with it.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => place());
    observer.observe(track);
    for (const button of buttons.current.values()) observer.observe(button);
    return () => observer.disconnect();
  }, [place, options]);

  // A scrolling row brings the chosen option into view.
  useEffect(() => {
    if (!scroll || value === null) return;
    const track = trackRef.current;
    const button = buttons.current.get(value);
    if (!track || !button) return;
    const left = button.offsetLeft - 8;
    const right = button.offsetLeft + button.offsetWidth + 8;
    if (left < track.scrollLeft) track.scrollTo({ left, behavior: "smooth" });
    else if (right > track.scrollLeft + track.clientWidth)
      track.scrollTo({ left: right - track.clientWidth, behavior: "smooth" });
  }, [scroll, value]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys = options.map((option) => option.key);
    const at = value === null ? -1 : keys.indexOf(value);
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (at + 1) % keys.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = (at - 1 + keys.length) % keys.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = keys.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(keys[next]);
    buttons.current.get(keys[next])?.focus();
  }

  const itemRole = role === "tablist" ? "tab" : "radio";
  const focusKey = value ?? options[0]?.key;

  return (
    <div
      ref={trackRef}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onKeyDown={onKeyDown}
      data-segmented=""
      className={`relative isolate rounded-xl border border-line bg-surface p-1 ${
        fill
          ? "grid grid-cols-[repeat(var(--phone),minmax(0,1fr))] gap-0.5 md:grid-cols-[repeat(var(--wide),minmax(max-content,1fr))]"
          : "flex gap-0.5"
      } ${scroll ? "overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : ""} ${className}`}
      style={
        fill
          ? ({ "--phone": phoneColumns ?? options.length, "--wide": options.length } as CSSProperties)
          : undefined
      }
    >
      <span
        ref={thumbRef}
        aria-hidden="true"
        data-segment-thumb=""
        className={`pointer-events-none absolute left-0 top-0 -z-10 rounded-lg opacity-0 transition-[transform,width,height,background-color,box-shadow] duration-[380ms] ease-[cubic-bezier(0.22,0.9,0.24,1)] will-change-transform motion-reduce:transition-none ${THUMB[activeTone]}`}
      />
      {options.map((option) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            ref={(node) => {
              if (node) buttons.current.set(option.key, node);
              else buttons.current.delete(option.key);
            }}
            type="button"
            role={itemRole}
            aria-selected={role === "tablist" ? on : undefined}
            aria-checked={role === "radiogroup" ? on : undefined}
            aria-label={option.ariaLabel}
            title={option.title}
            tabIndex={option.key === focusKey ? 0 : -1}
            onClick={() => onChange(option.key)}
            className={`relative flex shrink-0 select-none items-center justify-center rounded-lg font-semibold leading-none transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink ${
              stacked ? "flex-col gap-1" : "gap-1.5"
            } ${SIZES[size]} ${on ? ON_TEXT[activeTone] : "text-ink-muted hover:text-ink"}`}
          >
            <span className="whitespace-nowrap">{option.label}</span>
            {option.count !== undefined ? (
              <span
                className={`tnum whitespace-nowrap font-mono font-bold ${
                  stacked ? "text-[11px]" : "text-[0.92em]"
                } ${on ? "opacity-80" : "text-ink-faint"}`}
              >
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
