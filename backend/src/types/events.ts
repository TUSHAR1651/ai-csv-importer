/**
 * Public API contract of the import endpoint.
 *
 * NOTE: this file is intentionally mirrored in `frontend/src/lib/types.ts`.
 * A shared workspace package was considered and rejected: for ~80 lines of
 * types it complicates both Dockerfiles and tsconfigs for no real gain.
 * If you change anything here, change the frontend copy too.
 */

import type { CrmStatus, DataSource } from "../schemas/lead.schema.js";

/** A fully-normalized CRM lead. Every value is a string; "" means unknown. */
export interface LeadRecord {
  /** 0-based index of the data row in the uploaded CSV (header excluded). */
  row_index: number;
  created_at: string;
  name: string;
  email: string;
  country_code: string;
  mobile_without_country_code: string;
  company: string;
  city: string;
  state: string;
  country: string;
  lead_owner: string;
  crm_status: CrmStatus | "";
  crm_note: string;
  data_source: DataSource | "";
  possession_time: string;
  description: string;
}

export type SkipReasonCode = "MISSING_CONTACT" | "AI_FAILED" | "EMPTY_ROW";

export interface SkippedRecord {
  row_index: number;
  reason_code: SkipReasonCode;
  reason: string;
  /** The original CSV row, so the UI can show what was skipped. */
  raw: Record<string, string>;
}

export interface ImportSummary {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  durationMs: number;
}

/** NDJSON events streamed from POST /api/import. */
export interface StartEvent {
  type: "start";
  totalRows: number;
  totalBatches: number;
  batchSize: number;
}

export interface BatchEvent {
  type: "batch";
  batchIndex: number;
  /** Cumulative number of rows processed so far (across all batches). */
  processedRows: number;
  totalRows: number;
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

export interface DoneEvent {
  type: "done";
  summary: ImportSummary;
  /** Self-contained final state, sorted by row_index. */
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

export interface ErrorEvent {
  type: "error";
  code: string;
  message: string;
}

export type ImportEvent = StartEvent | BatchEvent | DoneEvent | ErrorEvent;

/** Shape of every non-streaming (4xx/5xx) error response. */
export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
