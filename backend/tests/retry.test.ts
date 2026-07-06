import { afterEach, describe, expect, it, vi } from "vitest";
import { retry, RetryableError } from "../src/utils/retry.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("retry", () => {
  it("returns immediately on success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    await expect(retry(fn, { attempts: 3 })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries RetryableError and passes the previous error to the next attempt", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new RetryableError("bad json"))
      .mockResolvedValueOnce("ok");

    await expect(retry(fn, { attempts: 3, baseDelayMs: 1 })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    const [attempt, lastError] = fn.mock.calls[1] as [number, Error];
    expect(attempt).toBe(2);
    expect(lastError.message).toBe("bad json");
  });

  it("does not retry non-retryable errors", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fatal"));
    await expect(retry(fn, { attempts: 3, baseDelayMs: 1 })).rejects.toThrow("fatal");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("throws the last error after exhausting attempts", async () => {
    const fn = vi.fn().mockRejectedValue(new RetryableError("still failing"));
    await expect(retry(fn, { attempts: 3, baseDelayMs: 1 })).rejects.toThrow("still failing");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("honors a server-provided retryAfterMs", async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new RetryableError("429", { retryAfterMs: 5000 }))
      .mockResolvedValueOnce("ok");

    const promise = retry(fn, { attempts: 2, baseDelayMs: 1 });
    await vi.advanceTimersByTimeAsync(4999);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("clamps a large Retry-After to maxDelayMs", async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new RetryableError("429", { retryAfterMs: 120_000 }))
      .mockResolvedValueOnce("ok");

    const promise = retry(fn, { attempts: 2, baseDelayMs: 1, maxDelayMs: 15_000 });
    // Would still be sleeping at 120s if uncapped; clamp fires at 15s.
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(promise).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("aborts the backoff sleep when the signal fires", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fn = vi.fn().mockRejectedValue(new RetryableError("slow"));

    const promise = retry(fn, {
      attempts: 5,
      baseDelayMs: 60_000,
      signal: controller.signal,
    });
    const expectation = expect(promise).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await expectation;
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
