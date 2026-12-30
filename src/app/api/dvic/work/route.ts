import { after } from "next/server";
import { CONNECTOR_STATES, type ConnectorState } from "@/lib/dvic";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  alertOutage,
  dvicEnabled,
  lastAsked,
  leaseJob,
  noteLaptop,
  refuse,
  reply,
  requireLaptop,
  tonightNow,
} from "@/lib/server/dvic";
import { checkPhotos, checksDue } from "@/lib/server/dvicAi";

/** For a comparing it picks up after answering. */
export const maxDuration = 300;

/**
 * The laptop's heartbeat, and the next van to read.
 *
 * { state, version } → { enabled, open, stillOut, job }. One van at a time;
 * the laptop asks again once it has reported.
 *
 * { peek: true } → { asked }. Only whether a closer has asked for anything
 * since, for every few seconds in between.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const laptop = await requireLaptop(request);
  if (!laptop) return refuse("This laptop is not connected any more.", 401);
  const body: { state?: unknown; version?: unknown; peek?: unknown } = await request.json().catch(() => ({}));
  if (body?.peek === true) return reply({ asked: await lastAsked() });
  if (!CONNECTOR_STATES.includes(body?.state as ConnectorState)) return refuse("Malformed request.", 400);
  const own = body.state as ConnectorState;
  const version = typeof body.version === "string" ? body.version.slice(0, 20) : "";

  const [enabled, { night, open }, station] = await Promise.all([
    dvicEnabled(),
    tonightNow(),
    noteLaptop(laptop.id, laptop.data, own, version),
  ]);
  if (!enabled || !open) return reply({ enabled, open, stillOut: 0, job: null });

  if (station === "signedOut" || station === "blocked") {
    after(() =>
      alertOutage(station, night).catch((error) => console.error("DVIC alert failed:", error)),
    );
  }

  after(async () => {
    try {
      const vans = await checksDue(night);
      await Promise.all(vans.map((vanId) => checkPhotos(night, vanId)));
    } catch (error) {
      console.error("DVIC photos not compared:", error);
    }
  });

  const session = getAdminDb().doc(`sessions/${night}`);
  const [expected, home, job] = await Promise.all([
    session.get(),
    session.collection("entries").where("status", "==", "clockedOut").count().get(),
    own === "ok" ? leaseJob(night, laptop.id) : null,
  ]);
  const total = Number(expected.get("totalExpected")) || 0;
  return reply({ enabled, open, stillOut: Math.max(0, total - home.data().count), job });
}
