import type { Env } from "../config/env.js";
import { llmEnvelopeJsonSchema } from "../schemas/lead.schema.js";
import { buildUserMessage, SYSTEM_PROMPT } from "./prompt.js";
import { providerFetch, type ExtractRequest, type LlmProvider } from "./provider.js";

const URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
// Skill-recommended default; override with LLM_MODEL (e.g. claude-haiku-4-5
// for cheaper high-volume imports).
const DEFAULT_MODEL = "claude-opus-4-8";
const TOOL_NAME = "emit_crm_records";

interface AnthropicResponse {
  content?: Array<{ type: string; input?: unknown }>;
  stop_reason?: string;
}

/**
 * Anthropic Messages API with forced tool use: the envelope schema is the
 * tool's input_schema, so the returned tool input is guaranteed-parse JSON.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(env: Env) {
    this.apiKey = env.ANTHROPIC_API_KEY ?? "";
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
          "x-api-key": this.apiKey,
          "anthropic-version": API_VERSION,
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: 16000,
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: buildUserMessage(request.rows, request.correction),
            },
          ],
          tools: [
            {
              name: TOOL_NAME,
              description:
                "Submit the extracted GrowEasy CRM records for this batch of CSV rows.",
              input_schema: llmEnvelopeJsonSchema(),
            },
          ],
          tool_choice: { type: "tool", name: TOOL_NAME },
        }),
      },
      { timeoutMs: this.timeoutMs, signal },
    );

    const payload = (await response.json()) as AnthropicResponse;
    if (payload.stop_reason === "refusal") {
      throw new Error("anthropic: request was declined by safety classifiers");
    }
    const toolUse = payload.content?.find((block) => block.type === "tool_use");
    if (!toolUse?.input) {
      throw new Error(
        `anthropic: no tool_use block in response (stop_reason=${payload.stop_reason ?? "unknown"})`,
      );
    }
    return JSON.stringify(toolUse.input);
  }
}
