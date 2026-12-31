/**
 * The models that can compare a van's photos. Settings offers these, and the
 * server takes no other id.
 *
 * Prices are dollars per million tokens on the paid tier, thinking counted as
 * output, from aistudio.google.com/docs/pricing on 30 December 2026. Google
 * changes them: what a van really cost is worked out from these.
 */
export type DvicModel = {
  id: string;
  label: string;
  provider: "gemini";
  input: number;
  output: number;
  note: string;
};

export const DVIC_MODELS: readonly DvicModel[] = [
  {
    id: "gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro",
    provider: "gemini",
    input: 2,
    output: 12,
    note: "Looks the most carefully. Google calls it a preview, so it can change.",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    provider: "gemini",
    // From 1 January 2027. Half that until then.
    input: 1.5,
    output: 7.5,
    note: "Quicker and cheaper.",
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    provider: "gemini",
    input: 0.3,
    output: 2.5,
    note: "The cheapest. The most likely to miss something small.",
  },
];

export const DEFAULT_DVIC_MODEL = DVIC_MODELS[0].id;

export const dvicModel = (id: unknown): DvicModel | null =>
  DVIC_MODELS.find((one) => one.id === id) ?? null;

export const costOf = (model: DvicModel, tokensIn: number, tokensOut: number) =>
  (tokensIn * model.input + tokensOut * model.output) / 1_000_000;

/**
 * Finds the mirrors, lights and wheels on the photos, whichever model is picked
 * above. As right as 3.8 Flash and three times as quick, because it can be told
 * not to think (31 December 2026). Flash-Lite mixes up left and right.
 */
export const DVIC_FINDER: DvicModel = {
  id: "gemini-3.6-flash",
  label: "Gemini 3.6 Flash",
  provider: "gemini",
  // From 1 January 2027. Half that until then.
  input: 1.5,
  output: 7.5,
  note: "",
};

/** Measured on 31 December 2026 on real vans, the thinking included: finding the parts, then checking them. */
const FIND = { in: 5_600, out: 950 };
const CHECK = { in: 19_000, out: 1_150 };

/** "4¢", near enough: a van with more on it takes more thinking. */
export const centsPerVan = (model: DvicModel) =>
  `${Math.max(1, Math.round((costOf(DVIC_FINDER, FIND.in, FIND.out) + costOf(model, CHECK.in, CHECK.out)) * 100))}¢`;
