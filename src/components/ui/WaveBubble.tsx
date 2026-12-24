import { BUD_WAVE, CRASH_WAVE, RESCUE_WAVE, TRAINER_WAVE, waveTone } from "@/lib/waves";

/**
 * A driver's wave, as a small coloured bubble in front of his name.
 *
 * The same bubble on the opener's list, the dispatch roster and the closer's
 * cards, so C0 is white and W1 is pink wherever anybody is looking. Nothing
 * renders for a driver with no wave — most nights before this existed, and a
 * driver added by hand who was never on the opening.
 */
export function WaveBubble({
  wave,
  size = "sm",
}: {
  wave: string | null | undefined;
  size?: "sm" | "md";
}) {
  if (!wave) return null;

  return (
    <span
      className={`tnum inline-flex shrink-0 items-center justify-center rounded-full border font-mono font-bold leading-none ${
        size === "md"
          ? "h-7 min-w-10 px-2 text-[12px]"
          : `h-5 min-w-8 text-[10px] ${wave === CRASH_WAVE ? "px-1" : "px-1.5"}`
      } ${waveTone(wave)}`}
      title={
        wave === TRAINER_WAVE
          ? "Trainer"
          : wave === BUD_WAVE
            ? "BUD — leaves early"
            : wave === RESCUE_WAVE
              ? "On rescues"
            : wave === CRASH_WAVE
              ? "Crash wave — launches last"
            : wave.startsWith("C")
              ? `Cycle ${wave.slice(1)}`
              : `Wave ${wave.slice(1)}`
      }
    >
      {wave}
    </span>
  );
}
