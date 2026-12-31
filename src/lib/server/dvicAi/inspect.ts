import sharp from "sharp";
import type { DvicPhotoView } from "@/lib/dvic";
import { isInside, type DamageBox } from "@/lib/dvicDamage";
import { DVIC_FINDER, costOf, type DvicModel } from "@/lib/dvicModels";
import {
  PARTS,
  SIDES,
  finderQuestion,
  questionFor,
  readParts,
  readSide,
  settle,
  toSearch,
  type Comparison,
  type FoundPart,
  type Item,
  type Photo,
  type PhotoPair,
} from "@/lib/server/dvicAi/prompt";
import { AiError, type AiAsk, type AiProvider } from "@/lib/server/dvicAi/types";

/**
 * One van's photos, looked at: find the parts, cut each one out, compare it.
 * Every photo at once, then every side at once, so a van takes about as long
 * as its slowest side.
 * Shared with scripts/dvic-compare.mjs, so what is measured there runs here.
 */

/** Room around a part, so a piece hanging off it is in the picture. */
const AROUND = 0.2;
const LONGEST_SIDE = 768;
/** A patch no bigger than this has nothing in it that half the detail would lose. */
const SMALL_SIDE = 384;

async function closeUp(photo: Photo, box: DamageBox): Promise<Photo> {
  const picture = sharp(photo.bytes);
  const { width = 0, height = 0 } = await picture.metadata();
  const [top, left, bottom, right] = box.map((one) => one / 1000);
  const down = (bottom - top) * AROUND + 0.015;
  const across = (right - left) * AROUND + 0.015;
  const x = Math.floor(Math.max(0, left - across) * width);
  const y = Math.floor(Math.max(0, top - down) * height);
  const wide = Math.max(1, Math.ceil(Math.min(1, right + across) * width) - x);
  const tall = Math.max(1, Math.ceil(Math.min(1, bottom + down) * height) - y);
  const bytes = await picture
    .extract({ left: x, top: y, width: wide, height: tall })
    .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside" })
    .jpeg({ quality: 88 })
    .toBuffer();
  return { bytes: new Uint8Array(bytes), type: "image/jpeg", small: Math.max(wide, tall) <= SMALL_SIDE };
}

/** Every part on these post photos beside itself before, then the whole photos. */
export async function itemsFor(
  pairs: readonly PhotoPair[],
  found: readonly FoundPart[],
  views: readonly DvicPhotoView[],
): Promise<Item[]> {
  const photo = (phase: "pre" | "post", view: PhotoPair["view"]) => pairs.find((one) => one.view === view)?.[phase];
  const parts = found
    .filter(({ phase, view }) => phase === "post" && views.includes(view))
    .sort((a, b) => order(a) - order(b))
    .map(async ({ view, part, box }): Promise<Item | null> => {
      const post = photo("post", view);
      if (!post) return null;
      // On the same side's photo if it is there, or on whichever has it.
      const before = found.filter((one) => one.phase === "pre" && one.part === part);
      const was = before.find((one) => one.view === view) ?? before[0];
      const pre = was && photo("pre", was.view);
      const [cutPre, cutPost] = await Promise.all([pre ? closeUp(pre, was.box) : null, closeUp(post, box)]);
      return { view, part, pre: cutPre, post: cutPost, box };
    });
  const whole = pairs.filter(({ view }) => views.includes(view)).map(({ view, pre, post }): Item => ({ view, part: null, pre, post, box: null }));
  return [...(await Promise.all(parts)).filter((one) => one !== null), ...whole];
}

const VIEWS = Object.keys(PARTS);
const order = ({ view, part }: FoundPart) => VIEWS.indexOf(view) * 10 + (PARTS[view]?.indexOf(part) ?? 0);

/**
 * The closer is waiting, with a driver beside him, so all of it is over in this
 * long. What has no answer by then is said to be not checked. Most vans took 9
 * to 16 seconds on 31 December 2026.
 */
const LONGEST_MS = 25_000;
/** Long enough for nearly every answer. A stuck one is dropped and asked again. */
const FIND_MS = 8_000;
const CHECK_MS = 17_000;
/** With less than this left, asking again would only cost money. */
const WORTH_ASKING_MS = 4_000;
/** Google says "busy" for a moment at a time. */
const PAUSE_MS = 1_000;

export type Inspected = {
  /** What was seen, with any side that failed twice said to be not checked. Null when they all did. */
  result: Comparison | null;
  error: AiError | null;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  /** How long finding the parts took, for tuning. */
  findMs: number;
};

/** Never throws for a model's failure: what it cost has to be counted. */
export async function inspect(
  provider: AiProvider,
  model: DvicModel,
  pairs: readonly PhotoPair[],
  known: readonly string[],
  /** Ask a question once more if it fails, for any reason. Never more than that: it costs money. */
  again = true,
): Promise<Inspected> {
  const done: Inspected = { result: null, error: null, tokensIn: 0, tokensOut: 0, cost: 0, findMs: 0 };
  async function once<T>(who: DvicModel, question: AiAsk, timeoutMs: number, read: (said: string) => T | null): Promise<T> {
    const count = ({ tokensIn, tokensOut }: { tokensIn: number; tokensOut: number }) => {
      done.tokensIn += tokensIn;
      done.tokensOut += tokensOut;
      done.cost += costOf(who, tokensIn, tokensOut);
    };
    try {
      const answer = await provider.ask(who.id, { ...question, timeoutMs });
      count(answer);
      const said = read(answer.text);
      if (said === null) throw new AiError("badAnswer", "The answer did not read right.");
      return said;
    } catch (error) {
      if (error instanceof AiError) count(error.spent);
      throw error;
    }
  }
  const began = Date.now();
  const left = () => began + LONGEST_MS - Date.now();
  async function ask<T>(who: DvicModel, question: AiAsk, most: number, read: (said: string) => T | null) {
    try {
      return await once(who, question, Math.min(most, left()), read);
    } catch (error) {
      if (!again || left() < PAUSE_MS + WORTH_ASKING_MS) throw error;
      await new Promise((go) => setTimeout(go, PAUSE_MS));
      return once(who, question, Math.min(most, left()), read);
    }
  }
  const photos = toSearch(pairs);
  const searched = await Promise.allSettled(
    photos.map((one) => ask(DVIC_FINDER, finderQuestion(one), FIND_MS, (said) => readParts(said, one))),
  );
  done.findMs = Date.now() - began;
  const errors = searched.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
  const found = searched.flatMap((one) => (one.status === "fulfilled" ? one.value : []));
  // Without its close-ups a side would be called fine too easily.
  const lost = new Set(photos.filter((one, index) => one.phase === "post" && searched[index].status === "rejected").map(({ view }) => view));

  const sides = SIDES.map((views) => pairs.filter(({ view }) => views.includes(view) && !lost.has(view))).filter(
    (side) => side.length > 0,
  );
  const checked = await Promise.allSettled(
    sides.map(async (side) => {
      const views = side.map(({ view }) => view);
      const items = await itemsFor(pairs, found, views).catch((error: unknown) => {
        throw new AiError("photos", error instanceof Error ? error.message : "A photo could not be cut.");
      });
      return ask(model, questionFor(items, known), CHECK_MS, (said) => readSide(said, items));
    }),
  );
  const answers = checked.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
  checked.forEach((one, index) => {
    if (one.status === "fulfilled") return;
    errors.push(one.reason);
    for (const { view } of sides[index]) lost.add(view);
  });
  const [error] = errors;
  if (error !== undefined) done.error = error instanceof AiError ? error : new AiError("busy", String(error));
  // The inside alone is not a van that has been checked.
  if (pairs.some(({ view }) => !lost.has(view) && (!isInside(view) || pairs.every((one) => isInside(one.view))))) {
    done.result = settle([...answers, { seen: [], skipped: [...lost].map((view) => ({ view, reason: "failed" })) }]);
  }
  return done;
}
