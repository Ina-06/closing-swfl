/** One thing shown to a model, in order: words, or a photo. */
export type AiPart =
  | { text: string }
  /** `fine` for the outside of the van, where a scratch is a few pixels. */
  | { image: Uint8Array; type: string; fine: boolean };

export type AiQuestion = {
  system: string;
  parts: AiPart[];
  /** JSON Schema the answer has to fit. Checked again here whatever it says. */
  schema: unknown;
};

export type AiAnswer = { text: string; tokensIn: number; tokensOut: number };

/** A company's models. Another one is another of these. */
export type AiProvider = {
  ask: (modelId: string, question: AiQuestion) => Promise<AiAnswer>;
};

export const AI_ERRORS = [
  "noKey",
  "noCredits",
  "refused",
  "noModel",
  "busy",
  "badAnswer",
  "limit",
  "photos",
] as const;
export type AiErrorCode = (typeof AI_ERRORS)[number];

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    /** What it cost all the same. */
    readonly spent: { tokensIn: number; tokensOut: number } = { tokensIn: 0, tokensOut: 0 },
  ) {
    super(message);
  }
  /** Whether asking again could go any better. */
  get again() {
    return this.code === "busy" || this.code === "badAnswer" || this.code === "photos";
  }
}
