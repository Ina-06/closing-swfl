import { AiError, type AiAnswer, type AiProvider } from "@/lib/server/dvicAi/types";

const URL_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Well inside the job's lease, so a slow answer is never paid for twice. */
const TIMEOUT_MS = 150_000;
/** Thinking comes out of this too. */
const MAX_OUTPUT = 16_000;

type Said = {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { status?: string; message?: string };
};

function failure(status: number) {
  if (status === 402) return "noCredits";
  if (status === 404) return "noModel";
  return status === 408 || status === 429 || status >= 500 ? "busy" : "refused";
}

/** Google's Gemini. The key is the server's alone, and on the paid tier. */
export const gemini: AiProvider = {
  async ask(modelId, { system, parts, schema }): Promise<AiAnswer> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new AiError("noKey", "GEMINI_API_KEY is not set.");

    let status: number;
    let said: Said;
    try {
      const response = await fetch(`${URL_BASE}/${modelId}:generateContent`, {
        method: "POST",
        // In a header, not the address: addresses end up in logs.
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          store: false,
          systemInstruction: { parts: [{ text: system }] },
          contents: [
            {
              role: "user",
              parts: parts.map((part) =>
                "text" in part
                  ? { text: part.text }
                  : {
                      inlineData: { mimeType: part.type, data: Buffer.from(part.image).toString("base64") },
                      mediaResolution: { level: part.fine ? "MEDIA_RESOLUTION_HIGH" : "MEDIA_RESOLUTION_MEDIUM" },
                    },
              ),
            },
          ],
          generationConfig: {
            maxOutputTokens: MAX_OUTPUT,
            thinkingConfig: { thinkingLevel: "MEDIUM" },
            responseFormat: { text: { mimeType: "APPLICATION_JSON", schema } },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      said = await response.json();
    } catch (error) {
      throw new AiError("busy", error instanceof Error ? error.message : "No answer.");
    }
    if (status !== 200) {
      throw new AiError(failure(status), `Gemini ${status} ${said.error?.status ?? ""}: ${said.error?.message ?? ""}`.slice(0, 300));
    }

    const usage = said.usageMetadata ?? {};
    const spent = {
      tokensIn: usage.promptTokenCount ?? 0,
      tokensOut: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
    };
    const first = said.candidates?.[0];
    // Cut short or held back is not an answer, whatever came with it.
    if (first?.finishReason !== "STOP") {
      throw new AiError("badAnswer", `Gemini stopped: ${said.promptFeedback?.blockReason ?? first?.finishReason ?? "nothing said"}`, spent);
    }
    const text = (first.content?.parts ?? []).filter((one) => !one.thought).map((one) => one.text ?? "").join("");
    return { text, ...spent };
  },
};
