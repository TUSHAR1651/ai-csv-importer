/** Errors that are worth retrying (rate limits, transient 5xx, timeouts…). */
export class RetryableError extends Error {
  /** Server-suggested wait (e.g. from a 429 Retry-After), in milliseconds. */
  readonly retryAfterMs?: number;

  constructor(message: string, options?: { retryAfterMs?: number; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "RetryableError";
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface RetryOptions {
  /** Total attempts, including the first one. */
  attempts: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  onRetry?: (error: Error, nextAttempt: number) => void;
}

/**
 * Run `fn` with exponential backoff + full jitter. Only `RetryableError`s are
 * retried; anything else fails fast. `fn` receives the attempt number (1-based)
 * and the previous error, so callers can send corrective feedback to an LLM.
 */
export async function retry<T>(
  fn: (attempt: number, lastError?: Error) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const { attempts, baseDelayMs = 1000, maxDelayMs = 15_000, signal, onRetry } = options;
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn(attempt, lastError);
    } catch (error) {
      if (!(error instanceof RetryableError) || attempt === attempts) throw error;
      lastError = error;
      onRetry?.(error, attempt + 1);
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      // A server-suggested Retry-After is respected but still clamped to
      // maxDelayMs, so a large value can't stall the held-open request past a
      // proxy's idle timeout.
      const delay =
        error.retryAfterMs !== undefined
          ? Math.min(error.retryAfterMs, maxDelayMs)
          : Math.random() * backoff;
      await sleep(delay, signal);
    }
  }

  /* istanbul ignore next -- loop always returns or throws */
  throw lastError ?? new Error("retry: exhausted attempts");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
