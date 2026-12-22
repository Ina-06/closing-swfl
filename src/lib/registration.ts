/**
 * Van registrations: how long one has left, and which reminder is due.
 *
 * Pure, so the rules can be read and tested without Firestore or email. Dates
 * are calendar dates, `YYYY-MM-DD`, compared as days in the station timezone
 * — "today" comes from stationDateKey, never the device clock's own zone.
 */

/**
 * The days before expiry a reminder goes out on, latest first: 4, 3, 2 and 1
 * weeks, then 5, 3, 2 and 1 days.
 */
export const REMINDER_DAYS = [28, 21, 14, 7, 5, 3, 2, 1] as const;

/** A registration date as stored: `YYYY-MM-DD`, or "" for none typed yet. */
export function isRegistrationDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Whole days from `today` to `expires`, both `YYYY-MM-DD`. 0 is the day it
 * expires, negative is past it. Calendar arithmetic in UTC, so no daylight
 * saving change can make a day 23 or 25 hours long.
 */
export function daysUntil(expires: string, today: string): number {
  const ms =
    Date.parse(`${expires}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/**
 * Which reminder is due today, given the ones already sent, or null.
 *
 * Normally that is each of REMINDER_DAYS on its own day. But a run can be
 * missed, and a van can be typed in with four days already left — so the step
 * that counts is the smallest one today has reached. With four days left that
 * is 5: due if it was never sent, one email saying "4 days". Sending it marks
 * every step down to today as done — see markSent.
 *
 * Only that one step is looked at. An earlier one missing from `sent` is never
 * made up for: its moment has passed, and vans part-way through when the
 * 28-21-14 steps were added have only [7] or [7, 5] recorded.
 *
 * Nothing on or after the expiry day: the last reminder is the day before.
 */
export function dueReminder(daysLeft: number, sent: readonly number[]): number | null {
  if (daysLeft < 1) return null;
  const reached = REMINDER_DAYS.filter((step) => step >= daysLeft);
  if (reached.length === 0) return null;
  const step = Math.min(...reached);
  return sent.includes(step) ? null : step;
}

/** The steps a reminder sent with `daysLeft` to go covers, merged with `sent`. */
export function markSent(daysLeft: number, sent: readonly number[]): number[] {
  const covered = REMINDER_DAYS.filter((step) => step >= daysLeft);
  return [...new Set([...sent, ...covered])].sort((a, b) => b - a);
}

/** How the vans database shows a registration. */
export type RegistrationState = "none" | "ok" | "soon" | "expired";

export function registrationState(expires: string, today: string): RegistrationState {
  if (!isRegistrationDate(expires)) return "none";
  const left = daysUntil(expires, today);
  if (left < 0) return "expired";
  if (left <= REMINDER_DAYS[0]) return "soon";
  return "ok";
}

/** "Dec 1, 2026" — a stored date for people. Read in UTC, so it never shifts a day. */
export function registrationLabel(expires: string): string {
  if (!isRegistrationDate(expires)) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${expires}T12:00:00Z`));
}

/** Looks like an address: something@something.something, no spaces. */
export function isEmail(value: string): boolean {
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value);
}

/**
 * Addresses typed in one box — commas, semicolons, spaces or new lines
 * between them — lower-cased, de-duplicated, in the order typed. Anything that
 * is not an address comes back in `invalid` so the form can say so.
 */
export function parseEmails(raw: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const address = part.trim().toLowerCase();
    if (!address) continue;
    if (!isEmail(address)) invalid.push(part.trim());
    else if (!emails.includes(address)) emails.push(address);
  }
  return { emails, invalid };
}

/** "  Vendor  A " and "vendor a" are the same vendor. */
export function vendorKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** "in 7 days", "tomorrow", "today", "3 days ago". */
export function daysLeftPhrase(daysLeft: number): string {
  if (daysLeft === 0) return "today";
  if (daysLeft === 1) return "tomorrow";
  if (daysLeft === -1) return "yesterday";
  return daysLeft > 0 ? `in ${daysLeft} days` : `${-daysLeft} days ago`;
}
