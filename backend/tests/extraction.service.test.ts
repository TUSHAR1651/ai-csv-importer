import { describe, expect, it, vi } from "vitest";
import { ProviderConfigError, type ExtractRequest, type LlmProvider } from "../src/llm/provider.js";
import { runExtraction, type BatchResult } from "../src/services/extraction.service.js";
import { RetryableError } from "../src/utils/retry.js";
import { llmRecord } from "./helpers.js";

/** Provider whose responses are scripted per call. */
function scriptedProvider(
  script: (request: ExtractRequest, call: number) => string | Error,
): LlmProvider & { calls: ExtractRequest[] } {
  const calls: ExtractRequest[] = [];
  return {
    name: "scripted",
    model: "test",
    calls,
    async extract(request) {
      calls.push(request);
      const result = script(request, calls.length);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

const respondAll = (request: ExtractRequest): string =>
  JSON.stringify({
    records: request.rows.map((row) =>
      llmRecord(row.row_index, { name: row.data.name ?? "", email: row.data.email ?? "" }),
    ),
  });

const ROWS = [
  { name: "A", email: "a@x.com" },
  { name: "B", email: "b@x.com" },
  { name: "C", email: "c@x.com" },
];

const baseOptions = { batchSize: 2, concurrency: 2, maxRetries: 2, retryBaseDelayMs: 1 };

describe("runExtraction", () => {
  it("imports every row on the happy path and preserves the accounting invariant", async () => {
    const provider = scriptedProvider(respondAll);
    const result = await runExtraction(ROWS, { ...baseOptions, provider });

    expect(result.imported.map((r) => r.row_index)).toEqual([0, 1, 2]);
    expect(result.skipped).toEqual([]);
    expect(provider.calls.length).toBe(2); // 2 batches of size 2
  });

  it("re-requests only the rows the model omitted, with corrective feedback", async () => {
    const provider = scriptedProvider((request, call) => {
      if (call === 1) {
        // First batch attempt: drop row_index 1.
        return JSON.stringify({
          records: request.rows
            .filter((row) => row.row_index !== 1)
            .map((row) => llmRecord(row.row_index, { email: row.data.email ?? "" })),
        });
      }
      return respondAll(request);
    });

    const result = await runExtraction(ROWS.slice(0, 2), {
      ...baseOptions,
      concurrency: 1,
      provider,
    });

    expect(result.imported.map((r) => r.row_index)).toEqual([0, 1]);
    const retryCall = provider.calls[1]!;
    expect(retryCall.rows.map((r) => r.row_index)).toEqual([1]);
    expect(retryCall.correction).toMatch(/row_index 1/);
  });

  it("retries malformed JSON with the parse error as correction", async () => {
    const provider = scriptedProvider((request, call) =>
      call === 1 ? "```json\n{ not json" : respondAll(request),
    );

    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });
    expect(result.imported).toHaveLength(2);
    expect(provider.calls[1]?.correction).toMatch(/not valid JSON/);
  });

  it("tolerates markdown-fenced but valid responses", async () => {
    const provider = scriptedProvider((request) => `\`\`\`json\n${respondAll(request)}\n\`\`\``);
    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });
    expect(result.imported).toHaveLength(2);
  });

  it("drops hallucinated and duplicate row indices", async () => {
    const provider = scriptedProvider((request) =>
      JSON.stringify({
        records: [
          ...request.rows.map((row) => llmRecord(row.row_index, { email: "a@x.com" })),
          llmRecord(999, { email: "ghost@x.com" }), // hallucinated
          llmRecord(request.rows[0]!.row_index, { email: "dupe@x.com" }), // duplicate
        ],
      }),
    );

    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });
    expect(result.imported).toHaveLength(2);
    expect(result.imported.every((r) => r.email === "a@x.com")).toBe(true);
  });

  it("ignores a garbage record with a bad row_index instead of binding it to row 0", async () => {
    // A hallucinated record with row_index null coerces to nothing now; the
    // genuine row-0 record that follows must win.
    const provider = scriptedProvider(() =>
      JSON.stringify({
        records: [
          { row_index: null, name: "GARBAGE", email: "garbage@x.com" },
          llmRecord(0, { name: "Real Lead", email: "real@x.com" }),
          llmRecord(1, { name: "Second", email: "second@x.com" }),
        ],
      }),
    );
    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });
    expect(result.imported).toHaveLength(2);
    expect(result.imported.find((r) => r.row_index === 0)?.name).toBe("Real Lead");
    expect(result.imported.some((r) => r.name === "GARBAGE")).toBe(false);
  });

  it("keeps valid records when a sibling record is malformed", async () => {
    const provider = scriptedProvider(() =>
      JSON.stringify({
        records: [
          { row_index: "not-a-number", email: "junk@x.com" },
          llmRecord(0, { email: "a@x.com" }),
          llmRecord(1, { email: "b@x.com" }),
        ],
      }),
    );
    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });
    expect(result.imported.map((r) => r.row_index)).toEqual([0, 1]);
  });

  it("marks all rows of a batch AI_FAILED after retries are exhausted", async () => {
    const provider = scriptedProvider(() => new RetryableError("model exploded"));
    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });

    expect(result.imported).toEqual([]);
    expect(result.skipped).toHaveLength(2);
    expect(result.skipped[0]).toMatchObject({
      reason_code: "AI_FAILED",
      reason: expect.stringContaining("model exploded"),
    });
    expect(provider.calls.length).toBe(3); // 1 + 2 retries
  });

  it("skips records without contact info as MISSING_CONTACT", async () => {
    const provider = scriptedProvider((request) =>
      JSON.stringify({
        records: request.rows.map((row) =>
          llmRecord(row.row_index, { name: row.data.name ?? "" }), // no email/mobile
        ),
      }),
    );
    const result = await runExtraction(ROWS.slice(0, 2), { ...baseOptions, provider });

    expect(result.imported).toEqual([]);
    expect(result.skipped.map((s) => s.reason_code)).toEqual([
      "MISSING_CONTACT",
      "MISSING_CONTACT",
    ]);
    expect(result.skipped[0]?.raw).toEqual(ROWS[0]);
  });

  it("pre-skips all-empty rows without calling the provider", async () => {
    const provider = scriptedProvider(respondAll);
    const rows = [{ name: "A", email: "a@x.com" }, { name: "", email: "" }];
    const result = await runExtraction(rows, { ...baseOptions, provider });

    expect(result.skipped).toMatchObject([{ row_index: 1, reason_code: "EMPTY_ROW" }]);
    expect(provider.calls[0]?.rows.map((r) => r.row_index)).toEqual([0]);
  });

  it("aborts the whole run on provider misconfiguration", async () => {
    const provider = scriptedProvider(() => new ProviderConfigError("bad api key"));
    await expect(
      runExtraction(ROWS, { ...baseOptions, provider }),
    ).rejects.toThrow("bad api key");
  });

  it("streams batch results with cumulative progress", async () => {
    const provider = scriptedProvider(respondAll);
    const events: Array<{ batch: BatchResult; processedRows: number }> = [];
    const onBatch = vi.fn((batch: BatchResult, processedRows: number) => {
      events.push({ batch, processedRows });
    });

    await runExtraction(ROWS, { ...baseOptions, provider, onBatch });

    expect(onBatch).toHaveBeenCalledTimes(2);
    const processed = events.map((e) => e.processedRows).sort((a, b) => a - b);
    expect(processed).toEqual([2, 3]);
  });
});
