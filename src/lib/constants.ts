/**
 * Station-wide constants.
 *
 * The timezone here is the single source of truth for every rendered time in
 * the app. We never read the device timezone — the closer's phone, my laptop, the
 * Vercel server and the PDF must all agree on what "9:45" means.
 */
export const APP_NAME = "Closing";
export const STATION_CODE = "SWFL";
export const STATION_TIMEZONE = "America/New_York";

/**
 * Metric options, in order from best to worst finish.
 *
 * The stored value is the compact code; the label is what the station says out
 * loud and is what appears in the UI and on the PDF. Codes already written to
 * past sheets (OI, A, JA, JB, B, WB) are all still in this list, so widening
 * the scale did not orphan a single entry.
 *
 * `tone` is here rather than in a component so the scale and how it reads are
 * defined in one place. On it and everything above it is fine and shows green;
 * below that it darkens a step at a time to the bottom.
 */
export const METRICS = [
  { value: "FA", label: "F.A.", title: "Far above", tone: "good" },
  { value: "WA", label: "W.A.", title: "Well above", tone: "good" },
  { value: "A", label: "A", title: "Above", tone: "good" },
  { value: "JA", label: "J.A.", title: "Just above", tone: "good" },
  { value: "OI", label: "O.I.", title: "On it", tone: "good" },
  { value: "JB", label: "J.B.", title: "Just below", tone: "warn" },
  { value: "B", label: "B", title: "Below", tone: "caution" },
  { value: "WB", label: "W.B.", title: "Well below", tone: "bad" },
  { value: "FB", label: "F.B.", title: "Far below", tone: "critical" },
] as const;

export type Metric = (typeof METRICS)[number]["value"];

/**
 * A driver's scorecard tier, lowest to highest.
 *
 * Each one renders in its own metal — see the bronze, silver, gold and
 * platinum tokens in globals.css — so the bubble on the closer's phone is read by
 * colour before it is read by word.
 */
export const SCORECARDS = [
  { value: "bronze", label: "Bronze" },
  { value: "silver", label: "Silver" },
  { value: "gold", label: "Gold" },
  { value: "platinum", label: "Platinum" },
] as const;

export type Scorecard = (typeof SCORECARDS)[number]["value"];
export type MetricTone = (typeof METRICS)[number]["tone"];

/**
 * The handover checks, in the order the closer walks them at the van.
 *
 * Defined once, here, because three different things render this list — his
 * phone, the dispatcher's table and the PDF — and an order that drifts between
 * them is an order nobody can trust. Adding one is this line, a field on Entry,
 * a default where entries are created, and the name in firestore.rules — miss
 * the last of those and every tap on the new tile bounces.
 *
 * Three names each, for three widths, and the difference between them is the
 * job each one is doing. `label` is what the closer reads standing at the van, so it
 * names everything he is holding: the charger comes back with the sharpie, the
 * mobile comes back switched off. `short` is the same check the next morning,
 * as a column heading on the PDF a few characters wide, where the reminder has
 * already done its work and only the thing needs naming. `letter` is the
 * dispatcher's table, for a check nobody has made yet.
 *
 * Two halves, laid out the way the closer asked for them on the phone: the van —
 * what comes back with it and the walk round it — above the Van issues bar,
 * and what the driver was lent below it. CHECKS is the two end to end, and is
 * what the table and the PDF read, so they keep one order with the phone.
 */
export const VAN_CHECKS = [
  { field: "fuel", label: "Fuel", short: "Fuel", letter: "F" },
  { field: "key", label: "Key", short: "Key", letter: "K" },
  { field: "charger", label: "Charger", short: "Charger", letter: "C" },
  /* Its own tile now. It was "Charger + Sharpie" on one, and a tick on that
     could not say which of the two had come back. */
  { field: "sharpie", label: "Sharpie", short: "Sharpie", letter: "Sh" },
  { field: "mobile", label: "Mobile + Off", short: "Mobile", letter: "M" },
  { field: "bungees", label: "2 Bungees", short: "Bungees", letter: "B" },
  /* The last three are the walk round the van rather than the armful he is
     handed back, which is why they are together and at the end: the first six
     are done standing at the door, these three are done on the way past.
     Doors and tyres before the lights because that is the direction he walks
     it — down the side, then round to the front. */
  { field: "doors", label: "Doors", short: "Doors", letter: "D" },
  { field: "tires", label: "Tires", short: "Tires", letter: "T" },
  { field: "lights", label: "Lights", short: "Lights", letter: "L" },
  /* What rides in the van all winter. `short` is one word each: it is a PDF
     heading in a column a few characters wide. */
  { field: "wiperFluid", label: "Wiper Fluid", short: "Wiper", letter: "W" },
  { field: "coolant", label: "Coolant", short: "Coolant", letter: "Co" },
  { field: "sandBags", label: "2 Sand Bags", short: "Sand", letter: "SB" },
] as const;

export type VanCheckField = (typeof VAN_CHECKS)[number]["field"];

/**
 * What the driver was handed for the shift rather than what came with the
 * van, so it sits under the Van issues bar instead of among the van's tiles.
 * The snack moved down here from the van's half for the same reason.
 */
export const GEAR_CHECKS = [
  { field: "ankleBoots", label: "Ankle Boots", short: "Boots", letter: "A" },
  { field: "iceCleats", label: "Ice Cleats", short: "Cleats", letter: "I" },
  { field: "snack", label: "Snack", short: "Snack", letter: "S" },
] as const;

export type CheckField = VanCheckField | (typeof GEAR_CHECKS)[number]["field"];

/**
 * Roles a session can be signed in under.
 *
 * `hr` is the narrowest of them by a long way. It reads tonight's roster and
 * writes one map on the session and nothing else — see the rules. That is the
 * whole portal: the person who reconciles hours is not in the yard and is not
 * on the phone, and nothing about the close is theirs to change.
 *
 * `repairs` is narrower still, and in a different direction: it is the only
 * role that cannot read a night at all. The repairs board carries its own copy
 * of everything it needs — van, driver, date — so the person fixing the vans
 * never sees a roster, an ETA, a clock-out or an infraction. That is not a
 * restriction that had to be argued for; it is simply everything they need and
 * nothing they do not.
 */
export const ROLES = ["dispatcher", "closer", "hr", "repairs", "mt", "settings", "onetime"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Which screens a dispatcher's code opens. Chosen when it is issued, stamped
 * into the session's token as `keyFor`, and enforced by firestore.rules.
 */
export const CODE_ACCESS = ["opener", "closer", "both"] as const;
export type CodeAccess = (typeof CODE_ACCESS)[number];

/** Codes issued before there was a choice were all for the close. */
export function codeAccessOf(value: unknown): CodeAccess {
  return CODE_ACCESS.includes(value as CodeAccess) ? (value as CodeAccess) : "closer";
}

/** Today's date in the station timezone, as the `YYYY-MM-DD` session id. */
export function stationDateKey(at: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD, which is exactly the session document id.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: STATION_TIMEZONE,
  }).format(at);
}

/**
 * Before this hour, we are still on the previous night's sheet.
 *
 * The close runs late. When the closer stamps the last van in at 00:40, that driver
 * belongs to the night that started the evening before — not to a brand new,
 * empty session. Every session id goes through stationNightKey, never through
 * the raw calendar date.
 *
 * Four, and it was seven for a while. Seven was for the morning after a close:
 * if the closer forgot to send the EOD sheet, somebody coming in at six had to
 * be able to find last night. Every closed night is filed as a PDF in Past
 * nights now, so that reason has gone — and the morning has a job of its own.
 * Cycle 0 launches at six, and the opener list it is launched off belongs to
 * the new day, the same day dispatch and the close will run on that evening.
 * The 4 AM auto-close (see /api/cron/autoclose) ends the old night first.
 */
export const NIGHT_ROLLOVER_HOUR = 4;

/** The session id for the night a given moment belongs to. */
export function stationNightKey(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STATION_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);

  const part = (type: string) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";

  // Build the date in UTC purely as a calendar, so subtracting a day cannot
  // trip over a daylight saving boundary.
  const calendar = new Date(
    `${part("year")}-${part("month")}-${part("day")}T00:00:00Z`,
  );
  if (Number(part("hour")) < NIGHT_ROLLOVER_HOUR) {
    calendar.setUTCDate(calendar.getUTCDate() - 1);
  }
  return calendar.toISOString().slice(0, 10);
}

/**
 * A stamped clock-out, rendered in the station timezone.
 *
 * Never the device timezone: the phone that stamped it, the laptop reading it
 * and the PDF must all print the same time.
 */
export function stationTimeLabel(at: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: STATION_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(at);
}

/** The same with the day in front — "Thu 5:10 PM" — for a time a day away. */
export function stationDayTimeLabel(at: Date): string {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: STATION_TIMEZONE,
    weekday: "short",
  }).format(at);
  return `${day} ${stationTimeLabel(at)}`;
}

/** A stamped clock-out as a 24-hour `HH:mm`, for `<input type="time">`. */
export function stationTimeInputValue(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: STATION_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);

  const part = (type: string) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "00";

  return `${part("hour")}:${part("minute")}`;
}

/**
 * How far the station is from UTC at a given instant.
 *
 * Read from the formatter rather than hard-coded, so the two nights a year
 * when the clocks move are not special cases.
 */
function stationOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STATION_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);

  const part = (type: string) =>
    Number(parts.find((candidate) => candidate.type === type)?.value ?? "0");

  const asIfUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
  );

  // Compare against the same instant floored to the minute, so the seconds
  // the formatter dropped do not leak into the offset.
  const flooredAt = Math.floor(at.getTime() / 60_000) * 60_000;
  return Math.round((asIfUtc - flooredAt) / 60_000);
}

/**
 * The real instant behind a wall-clock time typed on a given night.
 *
 * The closer corrects a clock-out by typing `00:14`, and that has to land fourteen
 * minutes after midnight on the night that *started* the evening before — the
 * same rollover stationNightKey uses. Resolved twice because the offset
 * depends on the instant and the instant depends on the offset.
 */
export function stationInstant(
  nightKey: string,
  hours: number,
  minutes: number,
): Date {
  const calendar = new Date(`${nightKey}T00:00:00Z`);
  if (hours < NIGHT_ROLLOVER_HOUR) {
    calendar.setUTCDate(calendar.getUTCDate() + 1);
  }

  const wall = Date.UTC(
    calendar.getUTCFullYear(),
    calendar.getUTCMonth(),
    calendar.getUTCDate(),
    hours,
    minutes,
  );

  const guess = new Date(wall - stationOffsetMinutes(new Date(wall)) * 60_000);
  return new Date(wall - stationOffsetMinutes(guess) * 60_000);
}

/** Long-form date for headers and the PDF, e.g. "Wed 12 Aug 2026". */
export function stationDateLabel(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: STATION_TIMEZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(at);
}
