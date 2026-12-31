import { MOST_NIGHTS, nightPlus, type HistoryVan } from "@/lib/dvicHistory";
import { nightKeyOf, requireRole } from "@/lib/server/auth";
import { refuse, reply } from "@/lib/server/dvic";
import { readHistory } from "@/lib/server/dvicHistory";

/**
 * What the DVIC checks found, a line a van: ?from=2026-12-28&to=2027-01-03.
 *
 * For the settings screen's counts and its download. That login cannot read a
 * night in the database, on purpose, so it is read here, without names.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type History = { from: string; to: string; vans: HistoryVan[] };

export async function GET(request: Request) {
  if (!(await requireRole(request, ["settings"]))) return refuse("Sign in to Settings again and retry.", 403);
  const { searchParams } = new URL(request.url);
  const from = nightKeyOf(searchParams.get("from"));
  const to = nightKeyOf(searchParams.get("to"));
  if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || from > to) {
    return refuse("Pick a first and a last night.", 400);
  }
  if (nightPlus(from, MOST_NIGHTS - 1) < to) return refuse(`${MOST_NIGHTS} nights at most. Pick fewer.`, 400);
  return reply({ from, to, vans: await readHistory(from, to) } satisfies History);
}
