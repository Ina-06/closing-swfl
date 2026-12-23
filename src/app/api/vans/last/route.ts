import type { DocumentData } from "firebase-admin/firestore";
import { stationNightKey, VAN_CHECKS } from "@/lib/constants";
import { getAdminDb } from "@/lib/firebase/admin";
import { boxValue, readForm, vanBoxes, type FormBox } from "@/lib/formBoxes";
import { DAYS_BACK, nightBefore } from "@/lib/lastVans";
import { openedAndLeft } from "@/lib/openedForms";
import { fail, requireRole } from "@/lib/server/auth";
import type { Entry } from "@/lib/types";

/**
 * Who had each van last, for Fleet.
 *
 * The Fleet login cannot read a night (firestore.rules), and still cannot: this
 * hands over the van, who drove it and how it was left, and nothing else on the
 * sheet. No returns, no infractions, no notes, no hours but the clock-out.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (value: unknown) => (typeof value === "string" ? value : "");
const check = (value: unknown) => (typeof value === "boolean" ? value : null);

function vanHalf(data: DocumentData, boxes: readonly FormBox[]) {
  const added = boxes.filter((box) => !VAN_CHECKS.some(({ field }) => field === box.id));
  return {
    seq: typeof data.seq === "number" ? data.seq : 0,
    driverId: text(data.driverId),
    fullName: text(data.fullName),
    isTrainer: data.isTrainer === true,
    secondTrip: data.secondTrip === true,
    van: text(data.van),
    vanOk: check(data.vanOk),
    vanIssues: text(data.vanIssues),
    grounded: data.grounded === true,
    clockOutManual: text(data.clockOutManual),
    clockOut: data.clockOut?.toMillis?.() ?? null,
    ...Object.fromEntries(
      VAN_CHECKS.map(({ field }) => [
        field,
        check(field === "mobile" ? (data.mobile ?? data.cell) : data[field]),
      ]),
    ),
    // A box moved up from under Van issues is read by name like the rest.
    ...Object.fromEntries(added.map((box) => [box.id, boxValue(data, box.id)])),
    extraChecks: Object.fromEntries(
      added
        .map((box) => [box.id, data.extraChecks?.[box.id]] as const)
        .filter(([, value]) => typeof value === "boolean"),
    ),
  };
}

const launch = (data: DocumentData) => ({
  fullName: text(data.fullName),
  nameKey: text(data.nameKey),
  van: text(data.van),
  wave: text(data.wave) || null,
  launched: data.launched === true,
});

export async function POST(request: Request) {
  if (!(await requireRole(request, ["repairs", "closer", "dispatcher"]))) {
    return fail("Sign in to Fleet again.", 401);
  }

  const db = getAdminDb();
  const tonight = stationNightKey();
  const rowsOf = async (night: string) =>
    (await db.collection(`openings/${night}/rows`).get()).docs.map((doc) => launch(doc.data()));

  try {
    const form = await db.doc("settings/closingForm").get();
    const boxes = vanBoxes(readForm(form.data()));
    const [today, nights] = await Promise.all([
      rowsOf(tonight),
      Promise.all(
        Array.from({ length: DAYS_BACK }, async (_, index) => {
          const nightKey = nightBefore(tonight, index + 1);
          const session = db.doc(`sessions/${nightKey}`);
          const [entries, rows, night] = await Promise.all([
            session.collection("entries").get(),
            rowsOf(nightKey),
            session.get(),
          ]);
          const roster: DocumentData[] = night.data()?.roster ?? [];
          return {
            nightKey,
            entries: entries.docs
              .filter((doc) => !openedAndLeft(doc.data() as Entry))
              .map((doc) => vanHalf(doc.data(), boxes)),
            rows,
            roster: roster.map((row) => ({
              driverId: text(row?.driverId),
              fullName: text(row?.fullName),
              openerName: text(row?.openerName),
            })),
          };
        }),
      ),
    ]);
    return Response.json(
      { nightKey: tonight, today, nights, boxes },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not read the past nights:", error);
    return fail("Could not read the past days.", 500);
  }
}
