/**
 * SUM — the Stand Up Meeting, as the station reads it out before launch.
 *
 * Word for word as Karim wrote it, emojis and all: they are how the drivers
 * recognise each point. Long, so it scrolls inside its own box rather than
 * pushing the launch list off the screen, and every line wraps — nothing on a
 * phone is cut off at the edge.
 */

type SumBlock = {
  title: string;
  /** Said in brackets after the title: "Quality", "Safety". */
  topic?: string;
  lines: string[];
  /** A paragraph rather than a list. */
  prose?: boolean;
};

const SUM: SumBlock[] = [
  {
    title: "SUM1",
    lines: [
      "🈳Flex: Make sure to sign out anyone assigned in, and sign in yourself",
      "🈳Flex: Answer POP-up Questions",
      "❌Don’t get infractions",
      "📈be back on time",
      "⏰clock in in 5min",
    ],
  },
  {
    title: "SUM2",
    lines: [
      "3 Things to check outside the Van:",
      "🛞Tires",
      "🚪Doors opening/closing",
      "💡Outside Lights",
      "4 things to check inside the Van",
      "⛽️fuel level",
      "🪫chargers",
      "2 Bunjees",
      "🪟keep the passenger window a bit open until u leave the station.",
    ],
  },
  {
    title: "SUM3",
    topic: "In the evening🌙",
    lines: [
      "📝Report to dispatch issues with Doors, Tires, lights before heading back > skip Amazon station",
      "❌check message in red on Fuel App, if down: just tap/swipe card",
      "🍼No pee bottles in the upper compartment",
      "🗑️Remove trash",
    ],
  },
  {
    title: "SUM4",
    topic: "Quality",
    lines: [
      "🔍read customer note",
      "🤝never hand a package to a household, always pic",
      "↔️Multi-stops, deliver each package to their respective stops, do not group them",
      "📖make sure you read the Apt #",
    ],
  },
  {
    title: "SUM5",
    topic: "Quality",
    lines: [
      "☎️when you are unable to deliver, call for 12 sec, and text, wait 30 sec and then mark.",
      "📸Always, shouldn't be blurry, and too dark",
    ],
  },
  {
    title: "SUM6",
    topic: "Safety",
    lines: [
      "🐶 Don’t deliver when dogs are outside, call/Text customer, if no action, mark the packages and bring them back",
    ],
  },
  {
    title: "SUMSWFL",
    prose: true,
    lines: [
      "we’re the only DSP who invests heavily in Drivers safety in Winter …. all vans for peak are already mobilized with front wheel drive + snow tires + snow chains + best cellphones ..",
    ],
  },
];

/** "3 Things to check outside the Van:" — a sub-heading inside SUM2, not a point. */
function isSubhead(line: string) {
  return /^\d+ things to check/i.test(line);
}

export function SumPanel({ id }: { id: string }) {
  return (
    <section
      id={id}
      aria-label="SUM — Stand Up Meeting"
      className="overflow-hidden rounded-xl border border-brand-line bg-surface"
    >
      <header className="border-b border-brand-line bg-brand-soft px-4 py-2.5">
        <h2 className="text-[15px] font-bold text-ink">
          SUM <span className="font-semibold text-brand">Stand Up Meeting</span>
        </h2>
      </header>
      <div
        tabIndex={0}
        className="max-h-[60dvh] overflow-y-auto overscroll-contain px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
      >
        <div className="space-y-4">
          {SUM.map((block) => (
            <article key={block.title}>
              <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-brand">
                {block.title}
                {block.topic ? (
                  <span className="ml-1.5 normal-case tracking-normal text-ink-muted">
                    ({block.topic})
                  </span>
                ) : null}
              </h3>
              {block.prose ? (
                <p className="mt-1.5 break-words text-[16px] leading-relaxed text-ink">
                  {block.lines[0]}
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {block.lines.map((line) =>
                    isSubhead(line) ? (
                      <li
                        key={line}
                        className="pt-1 text-[14px] font-semibold text-ink-muted"
                      >
                        {line}
                      </li>
                    ) : (
                      <li
                        key={line}
                        className="break-words rounded-lg bg-sunken/60 px-3 py-2 text-[16px] leading-snug text-ink"
                      >
                        {line}
                      </li>
                    ),
                  )}
                </ul>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
