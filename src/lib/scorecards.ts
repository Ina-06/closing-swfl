import type { Scorecard } from "@/lib/constants";
import type { Driver } from "@/lib/types";

/**
 * A driver's scorecards, week by week.
 *
 * `scorecard` on the driver is this week's, blank until dispatch enters it.
 * Starting a new week files it in `scorecards` under the week it was for. The
 * list goes no further back than KEEP.
 */
export const KEEP_SCORECARDS = 6;

/** `week` is null for a card graded before there was a week number. */
export type WeekCard = { week: number | null; value: Scorecard };

/** The filed list with this week's card put on the end. Oldest first. */
export function fileCard(
  driver: Pick<Driver, "scorecard" | "scorecards">,
  week: number | null,
): WeekCard[] {
  if (!driver.scorecard) return driver.scorecards;
  const others = driver.scorecards.filter((card) => week === null || card.week !== week);
  return [...others, { week, value: driver.scorecard }].slice(-KEEP_SCORECARDS);
}

/** Newest first, this week's included when it is in. */
export function cardHistory(
  driver: Pick<Driver, "scorecard" | "scorecards">,
  week: number | null,
): WeekCard[] {
  return [...fileCard(driver, week)].reverse();
}
