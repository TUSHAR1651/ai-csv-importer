import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import type { DoneEvent, ImportEvent, StartEvent } from "../src/types/events.js";

const TEST_ENV = {
  AI_PROVIDER: "mock",
  MAX_ROWS: "5",
  MAX_FILE_SIZE_MB: "0.01", // ~10 KB, to exercise the 413 path
  BATCH_SIZE: "2",
  LLM_CONCURRENCY: "2",
  MAX_RETRIES: "0",
} as NodeJS.ProcessEnv;

const CSV = [
  "Full Name,Email Address,Phone Number,Lead Status,Remarks",
  "John Doe,john@x.com,+91 9876543210,call back,likes 2BHK",
  "Jane Roe,jane@y.com,+91 8877665544,not interested,",
  "No Contact,,,followup,walk-in visitor",
].join("\n");

function parseNdjson(text: string): ImportEvent[] {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ImportEvent);
}

describe("POST /api/import", () => {
  let app: Express;

  beforeAll(async () => {
    app = await createApp(loadEnv(TEST_ENV));
  });

  it("streams start, batch and a self-contained done event", async () => {
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from(CSV), "leads.csv");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/x-ndjson");

    const events = parseNdjson(res.text);
    const start = events[0] as StartEvent;
    expect(start).toMatchObject({ type: "start", totalRows: 3, totalBatches: 2 });

    const batchEvents = events.filter((e) => e.type === "batch");
    expect(batchEvents.length).toBe(2);

    const done = events.at(-1) as DoneEvent;
    expect(done.type).toBe("done");
    expect(done.summary).toMatchObject({ totalRows: 3, importedCount: 2, skippedCount: 1 });
    expect(done.imported.map((r) => r.name)).toEqual(["John Doe", "Jane Roe"]);
    expect(done.imported[0]).toMatchObject({
      email: "john@x.com",
      country_code: "+91",
      mobile_without_country_code: "9876543210",
    });
    expect(done.skipped[0]).toMatchObject({ row_index: 2, reason_code: "MISSING_CONTACT" });
  });

  it("rejects requests without a file", async () => {
    const res = await request(app).post("/api/import");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("NO_FILE");
  });

  it("rejects non-CSV file extensions", async () => {
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from(CSV), "leads.xlsx");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_FILE_TYPE");
  });

  it("rejects empty files as invalid CSV", async () => {
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from(""), "empty.csv");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_CSV");
  });

  it("rejects header-only files", async () => {
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from("name,email\n"), "header.csv");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("EMPTY_CSV");
  });

  it("rejects files with more rows than MAX_ROWS", async () => {
    const big = ["name,email", ...Array.from({ length: 6 }, (_, i) => `L${i},l${i}@x.com`)].join(
      "\n",
    );
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from(big), "big.csv");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TOO_MANY_ROWS");
  });

  it("rejects oversized files with 413", async () => {
    const huge = `name,email\n${"x".repeat(20_000)},a@b.com\n`;
    const res = await request(app)
      .post("/api/import")
      .attach("file", Buffer.from(huge), "huge.csv");
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("FILE_TOO_LARGE");
  });
});

describe("GET /api/health", () => {
  it("reports the active provider", async () => {
    const app = await createApp(loadEnv(TEST_ENV));
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ok", provider: "mock" });
  });
});
