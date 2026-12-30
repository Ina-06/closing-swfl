import sharp from "sharp";
import type { DamageBox } from "@/lib/dvicDamage";
import { DVIC_FINDER, costOf, type DvicModel } from "@/lib/dvicModels";
import {
  PARTS,
  finderQuestion,
  questionFor,
  readAnswer,
  readParts,
  type Comparison,
  type FoundPart,
  type Item,
  type Photo,
  type PhotoPair,
} from "@/lib/server/dvicAi/prompt";
import { AiError, type AiProvider, type AiQuestion } from "@/lib/server/dvicAi/types";

/**
 * One van's photos, looked at: find the parts, cut each one out, compare it.
 * Shared with scripts/dvic-compare.mjs, so what is measured there runs here.
 */

/** Room around a part, so a piece hanging off it is in the picture. */
const AROUND = 0.2;
const LONGEST_SIDE = 768;

async function closeUp(photo: Photo, box: DamageBox): Promise<Photo> {
  const picture = sharp(photo.bytes);
  const { width = 0, height = 0 } = await picture.metadata();
  const [top, left, bottom, right] = box.map((one) => one / 1000);
  const down = (bottom - top) * AROUND + 0.015;
  const across = (right - left) * AROUND + 0.015;
  const x = Math.floor(Math.max(0, left - across) * width);
  const y = Math.floor(Math.max(0, top - down) * height);
  const bytes = await picture
    .extract({
      left: x,
      top: y,
      width: Math.max(1, Math.ceil(Math.min(1, right + across) * width) - x),
      height: Math.max(1, Math.ceil(Math.min(1, bottom + down) * height) - y),
    })
    .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside" })
    .jpeg({ quality: 88 })
    .toBuffer();
  return { bytes: new Uint8Array(bytes), type: "image/jpeg" };
}

/** Every part on a post photo beside itself before, then the whole photos. */
export async function itemsFor(pairs: readonly PhotoPair[], found: readonly FoundPart[]): Promise<Item[]> {
  const photo = (phase: "pre" | "post", view: PhotoPair["view"]) => pairs.find((one) => one.view === view)?.[phase];
  const parts = found
    .filter(({ phase }) => phase === "post")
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
  const whole = pairs.map(({ view, pre, post }): Item => ({ view, part: null, pre, post, box: null }));
  return [...(await Promise.all(parts)).filter((one) => one !== null), ...whole];
}

const VIEWS = Object.keys(PARTS);
const order = ({ view, part }: FoundPart) => VIEWS.indexOf(view) * 10 + (PARTS[view]?.indexOf(part) ?? 0);

export type Inspected = {
  result: Comparison | null;
  error: AiError | null;
  tokensIn: number;
  tokensOut: number;
  cost: number;
};

/** Never throws for a model's failure: what it cost has to be counted. */
export async function inspect(
  provider: AiProvider,
  model: DvicModel,
  pairs: readonly PhotoPair[],
  known: readonly string[],
): Promise<Inspected> {
  const done: Inspected = { result: null, error: null, tokensIn: 0, tokensOut: 0, cost: 0 };
  const ask = async (who: DvicModel, question: AiQuestion) => {
    const count = ({ tokensIn, tokensOut }: { tokensIn: number; tokensOut: number }) => {
      done.tokensIn += tokensIn;
      done.tokensOut += tokensOut;
      done.cost += costOf(who, tokensIn, tokensOut);
    };
    try {
      const answer = await provider.ask(who.id, question);
      count(answer);
      return answer.text;
    } catch (error) {
      if (error instanceof AiError) count(error.spent);
      throw error;
    }
  };
  try {
    let found: FoundPart[] | null = [];
    if (pairs.some(({ view }) => PARTS[view])) found = readParts(await ask(DVIC_FINDER, finderQuestion(pairs)));
    if (!found) throw new AiError("badAnswer", "Where the parts are did not read right.");
    const items = await itemsFor(pairs, found).catch((error: unknown) => {
      throw new AiError("photos", error instanceof Error ? error.message : "A photo could not be cut.");
    });
    done.result = readAnswer(await ask(model, questionFor(items, known)), items);
    if (!done.result) throw new AiError("badAnswer", "The answer did not read right.");
  } catch (error) {
    done.error = error instanceof AiError ? error : new AiError("busy", String(error));
  }
  return done;
}
