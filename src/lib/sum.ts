/**
 * SUM, the Stand Up Meeting, as the station reads it out before launch.
 *
 * What is here is what it said before it could be changed in Settings, word
 * for word as Karim wrote it, emojis and all: they are how the drivers
 * recognise each point. Shown until somebody saves their own.
 */
export type SumSection = {
  id: string;
  title: string;
  /** Said in brackets after the title: "Quality", "Safety". "" for none. */
  topic: string;
  lines: string[];
};

export const MAX_SECTIONS = 20;

export const DEFAULT_SUM: SumSection[] = [
  {
    id: "s1",
    title: "SUM1",
    topic: "",
    lines: [
      "🈳Flex: Make sure to sign out anyone assigned in, and sign in yourself",
      "🈳Flex: Answer POP-up Questions",
      "❌Don’t get infractions",
      "📈be back on time",
      "⏰clock in in 5min",
    ],
  },
  {
    id: "s2",
    title: "SUM2",
    topic: "",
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
    id: "s3",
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
    id: "s4",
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
    id: "s5",
    title: "SUM5",
    topic: "Quality",
    lines: [
      "☎️when you are unable to deliver, call for 12 sec, and text, wait 30 sec and then mark.",
      "📸Always, shouldn't be blurry, and too dark",
    ],
  },
  {
    id: "s6",
    title: "SUM6",
    topic: "Safety",
    lines: [
      "🐶 Don’t deliver when dogs are outside, call/Text customer, if no action, mark the packages and bring them back",
    ],
  },
  {
    id: "s7",
    title: "SUMSWFL",
    topic: "",
    lines: [
      "we’re the only DSP who invests heavily in Drivers safety in Winter …. all vans for peak are already mobilized with front wheel drive + snow tires + snow chains + best cellphones ..",
    ],
  },
];

/** "3 Things to check outside the Van:" is a heading over the points under it. */
export function isSubhead(line: string): boolean {
  return /:$/.test(line.trim()) || /^\d+ things to check/i.test(line);
}

/** One long line on its own is something to read out, not a list of one. */
export function isProse(section: SumSection): boolean {
  return section.lines.length === 1 && section.lines[0].length > 120;
}

export function newSectionId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** The saved meeting, read defensively. Null when nobody has saved one. */
export function readSum(raw: unknown): SumSection[] | null {
  if (!Array.isArray(raw)) return null;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return raw.flatMap((item, index) => {
    const lines = (Array.isArray(item?.lines) ? item.lines : []).map(text).filter(Boolean);
    const title = text(item?.title);
    return title || lines.length > 0
      ? [{ id: text(item?.id) || `s${index}`, title, topic: text(item?.topic), lines }]
      : [];
  });
}
