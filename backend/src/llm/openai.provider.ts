import type { Env } from "../config/env.js";
import { llmEnvelopeJsonSchema } from "../schemas/lead.schema.js";
import { buildUserMessage, SYSTEM_PROMPT } from "./prompt.js";
import { providerFetch, type ExtractRequest, type LlmProvider } from "./provider.js";

const URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_MODEL = "gpt-4o-mini";

interface OpenAiResponse {
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string;
  }>;
}

/** OpenAI Chat Completions with strict json_schema structured output. */
export class OpenAiProvider implements LlmProvider {
  readonly name = "openai";
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(env: Env) {
    this.apiKey = env.OPENAI_API_KEY ?? "";
    this.model = env.LLM_MODEL || DEFAULT_MODEL;
    this.timeoutMs = env.LLM_TIMEOUT_MS;
  }

  async extract(request: ExtractRequest, signal?: AbortSignal): Promise<string> {
    const response = await providerFetch(
      this.name,
      URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: buildUserMessage(request.rows, request.correction) },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "groweasy_crm_records",
              strict: true,
              schema: llmEnvelopeJsonSchema(),
            },
          },
        }),
      },
      { timeoutMs: this.timeoutMs, signal },
    );

    const payload = (await response.json()) as OpenAiResponse;
    const text = payload.choices?.[0]?.message?.content;
    if (!text) {
      throw new Error(
        `openai: empty response (finish_reason=${payload.choices?.[0]?.finish_reason ?? "unknown"})`,
      );
    }
    return text;
  }
}
