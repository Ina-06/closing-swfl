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

/** Measured on 30 December 2026: twelve photos and the questions, and the thinking. */
const VAN_IN = 11_300;
const VAN_OUT = 1_100;

/** "4¢", near enough: a van with more on it takes more thinking. */
export const centsPerVan = (model: DvicModel) =>
  `${Math.max(1, Math.round(costOf(model, VAN_IN, VAN_OUT) * 100))}¢`;
