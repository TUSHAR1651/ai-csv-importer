import type { Env } from "../config/env.js";
import { RetryableError } from "../utils/retry.js";

/** One CSV row handed to the model, tagged with its position for reconciliation. */
export interface BatchRow {
  row_index: number;
  data: Record<string, string>;
}

export interface ExtractRequest {
  rows: BatchRow[];
  /** Feedback about the previous failed attempt, for a corrective retry. */
  correction?: string;
}

/**
 * A provider turns a batch of rows into the model's raw text response
 * (expected to be the {"records": [...]} JSON envelope). Parsing, validation
 * and reconciliation happen upstream in the extraction service so every
 * provider stays a thin transport.
 */
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  extract(request: ExtractRequest, signal?: AbortSignal): Promise<string>;
}

/**
 * Misconfiguration (bad API key, unknown model...). Retrying cannot fix it,
 * and it will fail every batch — the extraction run aborts as a whole instead
 * of burning 50 doomed requests.
 */
export class ProviderConfigError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ProviderConfigError";
  }
}

/** Map an HTTP failure from any provider onto our retry semantics. */
export function classifyHttpError(
  provider: string,
  status: number,
  body: string,
  retryAfterHeader: string | null,
): Error {
  const detail = body.slice(0, 300);
  if (status === 401 || status === 403) {
    return new ProviderConfigError(`${provider}: authentication failed (HTTP ${status})`);
  }
  if (status === 429) {
    const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    return new RetryableError(`${provider}: rate limited (HTTP 429)`, {
      retryAfterMs: Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : undefined,
    });
  }
  if (status >= 500) {
    return new RetryableError(`${provider}: server error (HTTP ${status})`);
  }
  // Some providers report invalid API keys as 400s.
  if (status === 400 && /api[ _-]?key/i.test(body)) {
    return new ProviderConfigError(`${provider}: invalid API key (HTTP 400): ${detail}`);
  }
  return new Error(`${provider}: request failed (HTTP ${status}): ${detail}`);
}

/**
 * fetch() with a per-call timeout, caller cancellation, and error
 * classification shared by all HTTP providers.
 */
export async function providerFetch(
  provider: string,
  url: string,
  init: RequestInit,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<Response> {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetch(url, { ...init, signal });
  } catch (error) {
    // Caller cancelled (client disconnected) — fatal, not retryable.
    if (options.signal?.aborted) throw options.signal.reason ?? error;
    if (timeout.aborted) {
      throw new RetryableError(`${provider}: request timed out after ${options.timeoutMs}ms`);
    }
    throw new RetryableError(`${provider}: network error`, { cause: error });
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw classifyHttpError(provider, response.status, body, response.headers.get("retry-after"));
  }
  return response;
}

/** Strip `additionalProperties` for providers whose schema dialect rejects it. */
export function stripAdditionalProperties(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(stripAdditionalProperties);
  if (schema && typeof schema === "object") {
    return Object.fromEntries(
      Object.entries(schema as Record<string, unknown>)
        .filter(([key]) => key !== "additionalProperties")
        .map(([key, value]) => [key, stripAdditionalProperties(value)]),
    );
  }
  return schema;
}

export async function createProvider(env: Env): Promise<LlmProvider> {
  switch (env.AI_PROVIDER) {
    case "gemini": {
      const { GeminiProvider } = await import("./gemini.provider.js");
      return new GeminiProvider(env);
    }
    case "openai": {
      const { OpenAiProvider } = await import("./openai.provider.js");
      return new OpenAiProvider(env);
    }
    case "anthropic": {
      const { AnthropicProvider } = await import("./anthropic.provider.js");
      return new AnthropicProvider(env);
    }
    case "mock": {
      const { MockProvider } = await import("./mock.provider.js");
      return new MockProvider();
    }
  }
}
