import type { Env } from "../config/env.js";
import { llmEnvelopeJsonSchema } from "../schemas/lead.schema.js";
import { buildUserMessage, SYSTEM_PROMPT } from "./prompt.js";
import {
  providerFetch,
  stripAdditionalProperties,
  type ExtractRequest,
  type LlmProvider,
} from "./provider.js";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODEL = "gemini-2.5-flash";

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
}

/** Google Gemini via the generateContent REST API, with native JSON mode. */
export class GeminiProvider implements LlmProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(env: Env) {
    this.apiKey = env.GEMINI_API_KEY ?? "";
    this.model = env.LLM_MODEL || DEFAULT_MODEL;
    this.timeoutMs = env.LLM_TIMEOUT_MS;
  }

  async extract(request: ExtractRequest, signal?: AbortSignal): Promise<string> {
    const response = await providerFetch(
      this.name,
      `${BASE_URL}/${this.model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [{ text: buildUserMessage(request.rows, request.correction) }],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            // Gemini's OpenAPI-subset dialect rejects additionalProperties.
            responseSchema: stripAdditionalProperties(llmEnvelopeJsonSchema()),
            maxOutputTokens: 16384,
            // Extraction needs determinism, not deliberation.
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
      { timeoutMs: this.timeoutMs, signal },
    );

    const payload = (await response.json()) as GeminiResponse;
    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("");
    if (!text) {
      throw new Error(
        `gemini: empty response (finishReason=${payload.candidates?.[0]?.finishReason ?? "unknown"})`,
      );
    }
    return text;
  }
}
