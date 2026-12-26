import { METRICS, type MetricTone } from "@/lib/constants";
import type { Entry } from "@/lib/types";

/** How dispatch's half of a night reads: on the closing form and in the track record. */

/** A filled-in row's value, in the colour of what it is. */
export function Tinted({
  tone,
  children,
}: {
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`-my-0.5 block rounded-md border px-2 py-1.5 ${tone}`}>
      {children}
    </span>
  );
}

/** Nothing here, said quietly so the rows that do say something stand out. */
export function None({ children = "None" }: { children?: React.ReactNode }) {
  return <span className="text-ink-faint">{children}</span>;
}

/**
 * Rescues, signed and nothing else.
 *
 * Green for packages this driver picked up off someone else, red for packages
 * that had to be taken off him. The sign carries the whole meaning, so the
 * number keeps its `+` — a bare "23" would be the same glyphs as "-23" minus
 * the one character that matters.
 */
export function Rescues({ count }: { count: number }) {
  if (count === 0) return <None />;

  const took = count > 0;

  return (
    <span
      className={`tnum inline-block rounded-md border px-2 py-0.5 font-mono text-[17px] font-bold ${
        took
          ? "border-arrived-line bg-arrived-soft text-arrived"
          : "border-overdue-line bg-overdue-soft text-overdue"
      }`}
    >
      {took ? "+" : "-"}
      {Math.abs(count)}
    </span>
  );
}

/** The scale reads as a scale: green down to amber, orange, red, then darker. */
const METRIC_TONE: Record<MetricTone, string> = {
  good: "border-arrived-line bg-arrived-soft text-arrived",
  warn: "border-warn-line bg-warn-soft text-warn",
  caution: "border-caution-line bg-caution-soft text-caution",
  bad: "border-overdue-line bg-overdue-soft text-overdue",
  critical: "border-critical-line bg-critical-soft text-critical",
};

/**
 * Which way the driver's week is going, and where he sits on the scale.
 *
 * For the closer's eyes only — it is not a column on the paper sheet, so it will not
 * appear on the PDF. He is about to talk to this person; the arrow and the
 * colour are the part of that conversation he wants before he opens his mouth.
 *
 * And the scale said out loud, in grey, beside the code. The codes are the
 * dispatcher's shorthand: they type them all night and know them cold. The closer
 * reads one every few minutes, nine of them exist, and four begin with a J or a
 * W — O.I. against J.A. against J.B. is three letters apart and the whole
 * difference between a driver who is fine and one who is not. A tooltip is not
 * an answer on a phone, so the words are simply there.
 *
 * Small and faint on purpose. The pill is still the thing being read; this is
 * the gloss under it, and it must not compete with the colour that is doing the
 * real work.
 */
export function Performance({
  direction,
  metric,
}: {
  direction: Entry["performance"];
  metric: (typeof METRICS)[number] | undefined;
}) {
  if (!direction && !metric) return <None>Not set</None>;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {direction ? (
        <span
          role="img"
          aria-label={direction === "up" ? "Trending up" : "Trending down"}
          className="text-[24px] leading-none"
        >
          {direction === "up" ? "📈" : "📉"}
        </span>
      ) : null}
      {metric ? (
        <>
          <span
            className={`rounded-md border px-2 py-0.5 font-mono text-[16px] font-bold ${METRIC_TONE[metric.tone]}`}
          >
            {metric.label}
          </span>
          <span className="text-[14px] font-medium leading-none text-ink-faint">
            {metric.title}
          </span>
        </>
      ) : null}
    </span>
  );
}
