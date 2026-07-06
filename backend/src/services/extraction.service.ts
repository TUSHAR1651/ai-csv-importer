import { z } from "zod";
import { ProviderConfigError, type BatchRow, type LlmProvider } from "../llm/provider.js";
import { LlmRecordSchema, type LlmRecord } from "../schemas/lead.schema.js";
import type { LeadRecord, SkippedRecord } from "../types/events.js";
import { chunk } from "../utils/chunk.js";
import { mapWithConcurrency } from "../utils/pool.js";
import { retry, RetryableError } from "../utils/retry.js";
import { stripCodeFences } from "../utils/strings.js";
import { isEmptyRow } from "./csv.service.js";
import { applySkipRule, normalizeRecord } from "./normalize.service.js";

/** Only the outer shape; each record is validated individually in reconcile. */
const LlmRecordsEnvelope = z.object({ records: z.array(z.unknown()) });

export interface ExtractionOptions {
  provider: LlmProvider;
  batchSize: number;
  concurrency: number;
  /** Retries per batch on top of the first attempt. */
  maxRetries: number;
  /** Base backoff delay between attempts; overridable so tests run fast. */
  retryBaseDelayMs?: number;
  signal?: AbortSignal;
  /** Called as each batch finishes (completion order, not batch order). */
  onBatch?: (result: BatchResult, processedRows: number) => void;
}

export interface BatchResult {
  batchIndex: number;
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

export interface ExtractionResult {
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

/**
 * The import pipeline: chunk rows into batches, run them through the LLM with
 * bounded concurrency, reconcile the model's output against the input rows,
 * normalize deterministically, and enforce the accounting invariant
 * `imported + skipped === totalRows`.
 */
export async function runExtraction(
  rows: Record<string, string>[],
  options: ExtractionOptions,
): Promise<ExtractionResult> {
  const tagged: BatchRow[] = rows.map((data, row_index) => ({ row_index, data }));
  const batches = chunk(tagged, options.batchSize);
  let processedRows = 0;

  const results = await mapWithConcurrency(
    batches,
    options.concurrency,
    async (batch, batchIndex) => {
      const result = await processBatch(batch, batchIndex, options);
      processedRows += batch.length;
      options.onBatch?.(result, processedRows);
      return result;
    },
    options.signal,
  );

  const imported = results
    .flatMap((r) => r.imported)
    .sort((a, b) => a.row_index - b.row_index);
  const skipped = results
    .flatMap((r) => r.skipped)
    .sort((a, b) => a.row_index - b.row_index);

  if (imported.length + skipped.length !== rows.length) {
    throw new Error(
      `extraction accounting violated: ${imported.length} imported + ${skipped.length} skipped != ${rows.length} rows`,
    );
  }
  return { imported, skipped };
}

async function processBatch(
  batch: BatchRow[],
  batchIndex: number,
  options: ExtractionOptions,
): Promise<BatchResult> {
  const skipped: SkippedRecord[] = [];

  // Rows with no data at all never reach the LLM — cheaper and deterministic.
  const emptyRows = batch.filter((row) => isEmptyRow(row.data));
  for (const row of emptyRows) {
    skipped.push({
      row_index: row.row_index,
      reason_code: "EMPTY_ROW",
      reason: "Every cell in this row is empty",
      raw: row.data,
    });
  }

  const resolved = new Map<number, LlmRecord>();
  let pending = batch.filter((row) => !isEmptyRow(row.data));
  let batchFailure: Error | undefined;

  if (pending.length > 0) {
    try {
      await retry(
        async (_attempt, lastError) => {
          const raw = await options.provider.extract(
            { rows: pending, correction: lastError?.message },
            options.signal,
          );
          reconcile(raw, pending, resolved);
          pending = pending.filter((row) => !resolved.has(row.row_index));
          if (pending.length > 0) {
            // Valid response but rows are missing — re-ask for just those,
            // within the same retry budget.
            const missing = pending.map((row) => row.row_index).join(", ");
            throw new RetryableError(
              `no record was returned for row_index ${missing}; every input row must appear exactly once`,
            );
          }
        },
        {
          attempts: options.maxRetries + 1,
          baseDelayMs: options.retryBaseDelayMs,
          signal: options.signal,
        },
      );
    } catch (error) {
      // Misconfiguration or client cancellation kill the whole run; anything
      // else is contained to this batch.
      if (error instanceof ProviderConfigError || options.signal?.aborted) throw error;
      batchFailure = error instanceof Error ? error : new Error(String(error));
    }
  }

  const imported: LeadRecord[] = [];
  for (const row of batch) {
    if (emptyRows.includes(row)) continue;

    const llmRecord = resolved.get(row.row_index);
    if (!llmRecord) {
      skipped.push({
        row_index: row.row_index,
        reason_code: "AI_FAILED",
        reason: `AI processing failed after ${options.maxRetries + 1} attempts: ${batchFailure?.message ?? "row missing from response"}`,
        raw: row.data,
      });
      continue;
    }

    const record = normalizeRecord(llmRecord);
    const decision = applySkipRule(record);
    if (decision.skip) {
      skipped.push({
        row_index: row.row_index,
        reason_code: "MISSING_CONTACT",
        reason: decision.reason ?? "Missing contact information",
        raw: row.data,
      });
    } else {
      imported.push(record);
    }
  }

  return { batchIndex, imported, skipped };
}

/**
 * Parse the model's raw text and fold valid records into `resolved`.
 * LLMs drop, duplicate, and hallucinate row indices — only records matching a
 * pending input row count, first occurrence wins, everything else is ignored.
 * Malformed output throws a RetryableError whose message doubles as the
 * corrective feedback for the next attempt.
 */
function reconcile(
  raw: string,
  pending: BatchRow[],
  resolved: Map<number, LlmRecord>,
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFences(raw));
  } catch (error) {
    throw new RetryableError(
      `your response was not valid JSON (${error instanceof Error ? error.message : "parse error"}); respond with ONLY the {"records":[...]} object`,
    );
  }

  // The envelope must be shaped { records: [...] }; individual records are
  // validated one at a time below so a single malformed record (e.g. a
  // hallucinated null row_index) can't discard its valid siblings.
  const envelope = LlmRecordsEnvelope.safeParse(parsed);
  if (!envelope.success) {
    throw new RetryableError(
      `your response must be a JSON object of the form {"records":[...]}; respond with ONLY that object`,
    );
  }

  const validIndices = new Set(pending.map((row) => row.row_index));
  for (const candidate of envelope.data.records) {
    const record = LlmRecordSchema.safeParse(candidate);
    if (!record.success) continue; // skip garbage records; row is re-requested
    const { row_index } = record.data;
    if (validIndices.has(row_index) && !resolved.has(row_index)) {
      resolved.set(row_index, record.data);
    }
  }
}
