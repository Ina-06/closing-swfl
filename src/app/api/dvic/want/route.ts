import { after } from "next/server";
import { CHECK_AGAIN_MS } from "@/lib/dvic";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireStaff } from "@/lib/server/auth";
import { alertIfDead, askFor, dvicEnabled, isId, refuse, reply, tonightNow } from "@/lib/server/dvic";

/**
 * "I just saved this van", and Check again.
 *
 * { night, vanId, entryId, again }. The phone never waits on this for
 * anything; it only puts the van at the front of the laptop's list.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireStaff(request))) return refuse("Sign in again and retry.", 403);
  const body: Record<string, unknown> | null = await request.json().catch(() => null);
  if (!body || !isId(body.vanId) || !isId(body.entryId)) return refuse("Malformed request.", 400);
  const { vanId, entryId } = body;

  const [enabled, { night, open }] = await Promise.all([dvicEnabled(), tonightNow()]);
  if (!enabled) return refuse("The DVIC check is switched off.", 409);
  if (body.night !== night || !open) return refuse("That night is over.", 409);

  const db = getAdminDb();
  const [van, entry] = await Promise.all([
    db.doc(`vans/${vanId}`).get(),
    db.doc(`sessions/${night}/entries/${entryId}`).get(),
  ]);
  if (!van.exists || !entry.exists) return refuse("That van or driver is not there any more.", 404);

  const queued = await askFor({ night, vanId, entryId, again: body.again === true }, CHECK_AGAIN_MS);
  after(() => alertIfDead(night).catch((error) => console.error("DVIC alert failed:", error)));
  return reply({ queued });
}
