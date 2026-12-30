import { stationNightKey } from "@/lib/constants";
import { requireStaff } from "@/lib/server/auth";
import { isId, refuse, reply } from "@/lib/server/dvic";
import { decide } from "@/lib/server/dvicAi";

/**
 * Real damage or not, from the person looking at the van.
 *
 * { night, vanId, inspectionId, findingId, decision }. Only the answer is kept
 * here. Van issues is the closer's own field, and the form writes it.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const caller = await requireStaff(request);
  if (!caller) return refuse("Sign in again and retry.", 403);
  const body: Record<string, unknown> | null = await request.json().catch(() => null);
  const { vanId, inspectionId, findingId, decision } = body ?? {};
  if (!isId(vanId) || !isId(inspectionId) || !isId(findingId)) return refuse("Malformed request.", 400);
  if (decision !== "real" && decision !== "no") return refuse("Malformed request.", 400);
  const night = stationNightKey();
  if (body?.night !== night) return refuse("That night is over.", 409);
  return (await decide({ night, vanId, inspectionId, findingId }, decision, caller.uid))
    ? reply({ ok: true })
    : refuse("That finding is not there any more.", 404);
}
