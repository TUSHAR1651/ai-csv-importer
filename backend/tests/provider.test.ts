import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyHttpError, providerFetchJson, ProviderConfigError } from "../src/llm/provider.js";
import { RetryableError } from "../src/utils/retry.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function stubFetch(response: Response): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );
}

const opts = { timeoutMs: 5000 };

describe("providerFetchJson", () => {
  it("returns the parsed JSON body on success", async () => {
    stubFetch(new Response(JSON.stringify({ ok: true, n: 1 }), { status: 200 }));
    const body = await providerFetchJson("test", "http://x", { method: "POST" }, opts);
    expect(body).toEqual({ ok: true, n: 1 });
  });

  it("treats a non-JSON 200 (e.g. a proxy interstitial) as retryable", async () => {
    stubFetch(new Response("<html>gateway timeout</html>", { status: 200 }));
    await expect(
      providerFetchJson("test", "http://x", { method: "POST" }, opts),
    ).rejects.toBeInstanceOf(RetryableError);
  });

  it("classifies 5xx as retryable", async () => {
    stubFetch(new Response("upstream error", { status: 502 }));
    await expect(
      providerFetchJson("test", "http://x", { method: "POST" }, opts),
    ).rejects.toBeInstanceOf(RetryableError);
  });

  it("classifies auth failures as fatal ProviderConfigError", async () => {
    stubFetch(new Response("invalid key", { status: 401 }));
    await expect(
      providerFetchJson("test", "http://x", { method: "POST" }, opts),
    ).rejects.toBeInstanceOf(ProviderConfigError);
  });

  it("propagates caller cancellation as a fatal (non-retryable) error", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        controller.abort();
        throw init.signal?.reason ?? new DOMException("Aborted", "AbortError");
      }),
    );
    await expect(
      providerFetchJson("test", "http://x", { method: "POST" }, { ...opts, signal: controller.signal }),
    ).rejects.not.toBeInstanceOf(RetryableError);
  });
});

describe("classifyHttpError", () => {
  it("reads Retry-After seconds into retryAfterMs", () => {
    const err = classifyHttpError("test", 429, "slow down", "30");
    expect(err).toBeInstanceOf(RetryableError);
    expect((err as RetryableError).retryAfterMs).toBe(30_000);
  });

  it("treats a 400 mentioning the API key as a config error", () => {
    expect(classifyHttpError("test", 400, "invalid api key", null)).toBeInstanceOf(
      ProviderConfigError,
    );
  });
});
