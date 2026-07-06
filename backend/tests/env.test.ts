import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";

const base = { AI_PROVIDER: "mock" } as NodeJS.ProcessEnv;

describe("loadEnv", () => {
  it("applies defaults when values are absent", () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({ MAX_RETRIES: 2, BATCH_SIZE: 20, MAX_FILE_SIZE_MB: 5 });
  });

  it("treats a blank value as unset (default), not as 0", () => {
    const env = loadEnv({ ...base, MAX_RETRIES: "" });
    expect(env.MAX_RETRIES).toBe(2);
  });

  it("rejects Infinity for the file-size cap", () => {
    expect(() => loadEnv({ ...base, MAX_FILE_SIZE_MB: "Infinity" })).toThrow(/MAX_FILE_SIZE_MB/);
    expect(() => loadEnv({ ...base, MAX_FILE_SIZE_MB: "1e999" })).toThrow(/MAX_FILE_SIZE_MB/);
  });

  it("requires the API key for a non-mock provider", () => {
    expect(() => loadEnv({ AI_PROVIDER: "gemini" } as NodeJS.ProcessEnv)).toThrow(
      /GEMINI_API_KEY/,
    );
  });

  it("accepts a valid explicit configuration", () => {
    const env = loadEnv({ ...base, BATCH_SIZE: "10", LLM_CONCURRENCY: "4" });
    expect(env).toMatchObject({ BATCH_SIZE: 10, LLM_CONCURRENCY: 4 });
  });
});
