"use client";

import { WaveBubble } from "@/components/ui/WaveBubble";
import { WAVE_CHOICES } from "@/lib/waves";

/**
 * The wave bubble, as a control: tap it to change the wave. A native select
 * laid over the bubble, so it is the phone's own picker and the keyboard's.
 */
export function WavePicker({
  wave,
  label,
  onChange,
}: {
  wave: string | null;
  label: string;
  onChange: (wave: string | null) => void;
}) {
  return (
    <span className="group relative inline-flex w-[3.625rem] shrink-0 items-center gap-0.5 rounded-full pr-0.5 transition-shadow hover:ring-2 hover:ring-brand/25 focus-within:ring-2 focus-within:ring-brand/40">
      {wave ? (
        <WaveBubble wave={wave} />
      ) : (
        <span className="inline-flex h-5 min-w-8 items-center justify-center rounded-full border border-dashed border-line-strong px-1.5 text-[10px] font-bold text-ink-faint">
          +
        </span>
      )}
      {/* Says it opens: without it the bubble reads as a label. */}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-3 text-ink-faint transition-colors group-hover:text-brand"
        aria-hidden="true"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
      <select
        value={wave ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        aria-label={`Wave for ${label}`}
        title="Change the wave"
        className="absolute -inset-x-1 -inset-y-2.5 cursor-pointer opacity-0"
      >
        <option value="">No wave</option>
        {WAVE_CHOICES.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    </span>
  );
}
