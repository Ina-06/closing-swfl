import type { DocumentData } from "firebase-admin/firestore";
import { readDvicVan } from "@/lib/dvic";
import { SKIP_WORDS, VIEW_LABEL, readAi } from "@/lib/dvicDamage";
import { nightPlus, type HistoryCheck, type HistoryVan } from "@/lib/dvicHistory";
import { getAdminBucket, getAdminDb } from "@/lib/firebase/admin";
import { stationDayTimeLabel } from "@/lib/constants";
import { dropSentence, withNotes } from "@/lib/vanIssues";
import { vanKey } from "@/lib/vans";

const when = (at: number) => stationDayTimeLabel(new Date(at));
const num = (value: unknown) => (typeof value === "number" ? value : 0);
const said = (value: unknown) => (typeof value === "string" ? value : "");
const ms = (value: unknown): number | null => (value as { toMillis?: () => number } | null)?.toMillis?.() ?? null;

/** Every van asked about on these nights, with what was found and what was said of it. */
export async function readHistory(from: string, to: string): Promise<HistoryVan[]> {
  const db = getAdminDb();
  const vans = await db.collection("vans").select("van", "key").get();
  const names = new Map(vans.docs.map((doc) => [doc.id, { van: said(doc.get("van")), key: said(doc.get("key")) }]));
  const nights: string[] = [];
  for (let night = from; night <= to; night = nightPlus(night, 1)) nights.push(night);
  const each = await Promise.all(
    nights.map(async (night) => {
      const stored = await db.collection(`dvicNights/${night}/vans`).get();
      if (stored.empty) return [];
      const entries = await db.collection(`sessions/${night}/entries`).select("van", "vanIssues", "fullName").get();
      const byId = new Map(entries.docs.map((doc) => [doc.id, doc.data()]));
      return stored.docs.map((doc) => historyVan(night, doc.id, doc.data(), names.get(doc.id), byId));
    }),
  );
  return each.flat();
}

function historyVan(
  night: string,
  vanId: string,
  data: DocumentData,
  name: { van: string; key: string } | undefined,
  entries: ReadonlyMap<string, DocumentData>,
): HistoryVan {
  const van = readDvicVan(data, vanId);
  const own = Object.keys(van.wants).flatMap((id) => {
    const entry = entries.get(id);
    // He can have changed the van since. Then what he typed is about another.
    return entry && name && vanKey(said(entry.van)) === name.key ? [entry] : [];
  });
  const people = nameless([
    ...own.map((entry) => said(entry.fullName)),
    ...van.inspections.map((one) => one.driverName),
  ]);
  const looks = readAi(data.ai);
  const real = Object.values(looks).flatMap(({ findings }) => findings.filter(({ decision }) => decision === "real"));

  const closerTyped: string[] = [];
  const appAdded: string[] = [];
  for (const entry of own) {
    const all = said(entry.vanIssues).trim();
    const written = withNotes(all, { fuel: null, key: null, grounded: false });
    const notes = all.slice(0, all.length - written.length).replace(/[.,;\s]+$/, "");
    if (notes) appAdded.push(notes);
    let typed = written;
    for (const { text } of real) {
      const without = dropSentence(typed, text);
      if (without !== typed) appAdded.push(text);
      typed = without;
    }
    if (typed) closerTyped.push(people(typed));
  }

  return {
    night,
    van: name?.van || vanId,
    postDvic: van.inspections.some(({ phase }) => phase === "post") ? "done" : van.readAt !== null ? "not done" : "not checked",
    readError: van.readError,
    inspections: van.inspections.map(({ phase, at, photoCount }) => ({ phase, at: when(at), photos: photoCount })),
    checks: Object.entries(looks).map(([id, look]): HistoryCheck => {
      const raw = data.ai[id];
      const decided = new Map<unknown, unknown>(
        (Array.isArray(raw.findings) ? raw.findings : []).map((one: DocumentData | null) => [one?.id, one?.decidedAt]),
      );
      const asked = Math.max(0, ...Object.values(van.wants).filter((at) => at <= look.at));
      return {
        state: look.state,
        error: said(raw.error),
        model: said(raw.model),
        tries: num(raw.tries),
        cost: num(raw.cost),
        seconds: Math.round(num(raw.ms) / 1000),
        secondsFindingParts: Math.round(num(raw.findMs) / 1000),
        secondsFromSave: asked > 0 ? Math.round((look.at - asked) / 1000) : null,
        findings: look.findings.map((one) => {
          const at = ms(decided.get(one.id));
          return {
            side: VIEW_LABEL[one.view],
            part: one.area,
            words: one.text,
            kind: one.kind,
            confidence: one.confidence,
            when: !one.old ? "new" : one.same ? "looks the same before" : "maybe old",
            answer: one.decision === "real" ? "real" : one.decision === "no" ? "not damage" : "not answered",
            answeredAt: at === null ? "" : when(at),
          };
        }),
        thereBefore: look.already.map(({ view, text }) => ({ side: VIEW_LABEL[view], words: text })),
        notSeen: look.skipped.map(({ view, reason }) => ({ side: VIEW_LABEL[view], reason: SKIP_WORDS[reason] })),
        sidesWithoutPrePhoto: look.alone.map((view) => VIEW_LABEL[view]),
      };
    }),
    closerTyped,
    appAdded,
  };
}

/** Takes these people's names out of what somebody typed. */
function nameless(people: readonly string[]) {
  const names = new Set(people.flatMap((one) => one.toLowerCase().split(/[^\p{L}]+/u)).filter((one) => one.length > 2));
  return (typed: string) =>
    typed.replace(/\p{L}+/gu, (word) => (names.has(word.toLowerCase()) ? "[driver]" : word));
}

/**
 * Delete the DVIC photos of every night before this one. They are kept only
 * for the check and for the closer to look at while the van is there; the
 * real ones stay in Cortex. Safe to repeat. Gives back the nights it cleared.
 */
export async function dropOldPhotos(tonight: string): Promise<string[]> {
  const bucket = getAdminBucket();
  const [, , listed] = await bucket.getFiles({ prefix: "dvic/", delimiter: "/", autoPaginate: false });
  const nights = ((listed as { prefixes?: string[] } | undefined)?.prefixes ?? [])
    .map((prefix) => prefix.slice("dvic/".length, -1))
    .filter((night) => /^\d{4}-\d{2}-\d{2}$/.test(night) && night < tonight);
  for (const night of nights) {
    // The records first: one that says a photo is there must not outlive it.
    const vans = await getAdminDb().collection(`dvicNights/${night}/vans`).get();
    await Promise.all(
      vans.docs.map((doc) => {
        const inspections: unknown = doc.get("inspections");
        return Array.isArray(inspections)
          ? doc.ref.update({ inspections: inspections.map((one: DocumentData) => ({ ...one, photos: {} })) })
          : null;
      }),
    );
    await bucket.deleteFiles({ prefix: `dvic/${night}/` });
  }
  return nights;
}
