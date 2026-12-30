import { Timestamp } from "firebase-admin/firestore";
import { READ_ERRORS, type DvicReadError } from "@/lib/dvic";
import { stationNightKey } from "@/lib/constants";
import {
  isId,
  linkRef,
  refuse,
  reply,
  requireLaptop,
  saveReport,
  type ReportedInspection,
} from "@/lib/server/dvic";

/**
 * One van's DVICs, or why they could not be read.
 *
 * { night, vanId, leaseId, cortexId?, inspections } or { …, error }. Nothing
 * in it is trusted: one bad inspection refuses the whole report, because half
 * a page read as a whole one is how "not done" gets said by mistake.
 *
 * The answer lists the inspections whose photos are wanted next.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LIST = 60;
/** An instant with its own offset. Never a bare local time. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function readOne(value: unknown): ReportedInspection | null {
  if (!value || typeof value !== "object") return null;
  const { phase, at, driverName, result, photoCount } = value as Record<string, unknown>;
  if (phase !== "pre" && phase !== "post") return null;
  if (typeof at !== "string" || !INSTANT.test(at)) return null;
  const when = Date.parse(at);
  if (!Number.isFinite(when) || when > Date.now() + 10 * 60_000) return null;
  if (typeof driverName !== "string" || typeof result !== "string") return null;
  if (
    photoCount !== null &&
    photoCount !== undefined &&
    !(Number.isInteger(photoCount) && Number(photoCount) >= 0 && Number(photoCount) <= 20)
  ) {
    return null;
  }
  const line = (raw: string, max: number) => raw.replace(/\s+/g, " ").trim().slice(0, max);
  return {
    phase,
    at: when,
    driverName: line(driverName, 80),
    result: line(result, 40),
    photoCount: typeof photoCount === "number" ? photoCount : null,
  };
}

export async function POST(request: Request) {
  if (!(await requireLaptop(request))) return refuse("This laptop is not connected any more.", 401);

  const body: Record<string, unknown> | null = await request.json().catch(() => null);
  if (!body || !isId(body.vanId) || !isId(body.leaseId)) return refuse("Malformed request.", 400);
  // A night that has rolled over is finished with.
  const night = stationNightKey();
  if (body.night !== night) return refuse("That night is over.", 409);
  const lease = { night, vanId: body.vanId, leaseId: body.leaseId };

  let saved: Awaited<ReturnType<typeof saveReport>>;
  if (body.error !== undefined) {
    if (!READ_ERRORS.includes(body.error as DvicReadError)) return refuse("Malformed request.", 400);
    saved = await saveReport(lease, { error: body.error as DvicReadError });
  } else {
    const list = body.inspections;
    if (!Array.isArray(list) || list.length > MAX_LIST) return refuse("Malformed request.", 400);
    const inspections = list.map(readOne);
    if (inspections.some((one) => one === null)) return refuse("An inspection did not read right.", 400);
    saved = await saveReport(lease, { inspections: inspections as ReportedInspection[] });
    if (saved && typeof body.cortexId === "string" && /^[\w-]{1,80}$/.test(body.cortexId)) {
      const ref = linkRef(body.vanId);
      if ((await ref.get()).get("cortexId") !== body.cortexId) {
        await ref.set({ cortexId: body.cortexId, updatedAt: Timestamp.now() });
      }
    }
  }
  if (!saved) return refuse("Nobody asked for that van.", 404);
  return reply({
    ok: true,
    photos: saved.map(({ id, phase, at, driverName }) => ({
      id,
      phase,
      at: new Date(at).toISOString(),
      driverName,
    })),
  });
}
