import type { Request, Response } from "express";
import type { Env } from "../config/env.js";
import { ProviderConfigError, type LlmProvider } from "../llm/provider.js";
import { AppError } from "../middleware/error.middleware.js";
import { CsvParseError, parseCsvBuffer, type ParsedCsv } from "../services/csv.service.js";
import { runExtraction } from "../services/extraction.service.js";
import type { BatchEvent, DoneEvent, ErrorEvent, StartEvent } from "../types/events.js";
import { createNdjsonWriter } from "../utils/ndjson.js";

const ACCEPTED_EXTENSIONS = /\.(csv|tsv|txt)$/i;

/**
 * POST /api/import — multipart CSV in, NDJSON progress stream out.
 *
 * Validation failures happen before any byte is streamed and return plain
 * 4xx JSON. Once the stream opens, the HTTP status is committed, so failures
 * from that point are delivered as a terminal {"type":"error"} event instead.
 */
export function makeImportHandler(env: Env, provider: LlmProvider) {
  return async (req: Request, res: Response): Promise<void> => {
    const parsed = validateUpload(req, env);

    // Cancel in-flight LLM calls the moment the client goes away — a closed
    // tab must not keep burning provider quota for minutes.
    let clientGone = false;
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        clientGone = true;
        abort.abort();
      }
    });

    const writer = createNdjsonWriter(res);
    const totalRows = parsed.rows.length;
    const startedAt = Date.now();
    writer.write({
      type: "start",
      totalRows,
      totalBatches: Math.ceil(totalRows / env.BATCH_SIZE),
      batchSize: env.BATCH_SIZE,
    } satisfies StartEvent);

    try {
      const result = await runExtraction(parsed.rows, {
        provider,
        batchSize: env.BATCH_SIZE,
        concurrency: env.LLM_CONCURRENCY,
        maxRetries: env.MAX_RETRIES,
        signal: abort.signal,
        onBatch: (batch, processedRows) => {
          writer.write({
            type: "batch",
            batchIndex: batch.batchIndex,
            processedRows,
            totalRows,
            imported: batch.imported,
            skipped: batch.skipped,
          } satisfies BatchEvent);
        },
      });

      writer.write({
        type: "done",
        summary: {
          totalRows,
          importedCount: result.imported.length,
          skippedCount: result.skipped.length,
          durationMs: Date.now() - startedAt,
        },
        imported: result.imported,
        skipped: result.skipped,
      } satisfies DoneEvent);
    } catch (error) {
      abort.abort(); // stop any batches still in flight
      if (!clientGone) {
        const isConfig = error instanceof ProviderConfigError;
        if (!isConfig) console.error("[import]", error);
        writer.write({
          type: "error",
          code: isConfig ? "PROVIDER_CONFIG" : "INTERNAL",
          message: isConfig
            ? error.message
            : "Import failed unexpectedly while processing batches",
        } satisfies ErrorEvent);
      }
    } finally {
      writer.end();
    }
  };
}

function validateUpload(req: Request, env: Env): ParsedCsv {
  const file = req.file;
  if (!file) {
    throw new AppError(400, "NO_FILE", 'No file uploaded under multipart field "file"');
  }
  if (!ACCEPTED_EXTENSIONS.test(file.originalname)) {
    throw new AppError(
      400,
      "INVALID_FILE_TYPE",
      "Only .csv, .tsv and .txt files are accepted",
    );
  }

  let parsed: ParsedCsv;
  try {
    parsed = parseCsvBuffer(file.buffer);
  } catch (error) {
    if (error instanceof CsvParseError) {
      throw new AppError(400, "INVALID_CSV", error.message);
    }
    throw error;
  }

  if (parsed.rows.length === 0) {
    throw new AppError(400, "EMPTY_CSV", "CSV contains a header row but no data rows");
  }
  if (parsed.rows.length > env.MAX_ROWS) {
    throw new AppError(
      422,
      "TOO_MANY_ROWS",
      `CSV has ${parsed.rows.length} data rows; the maximum is ${env.MAX_ROWS}. Split the file and import in parts.`,
    );
  }
  return parsed;
}
