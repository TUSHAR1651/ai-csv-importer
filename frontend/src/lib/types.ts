/**
 * API contract of the import backend.
 *
 * NOTE: intentionally mirrored from `backend/src/types/events.ts` (plus the
 * field/enum constants from `backend/src/schemas/lead.schema.ts`). A shared
 * workspace package was considered and rejected — for this many lines it
 * complicates both Dockerfiles and tsconfigs for no real gain. If you change
 * anything here, change the backend copy too.
 */

export const CRM_FIELDS = [
  "created_at",
  "name",
  "email",
  "country_code",
  "mobile_without_country_code",
  "company",
  "city",
  "state",
  "country",
  "lead_owner",
  "crm_status",
  "crm_note",
  "data_source",
  "possession_time",
  "description",
] as const;

export type CrmField = (typeof CRM_FIELDS)[number];

export type CrmStatus =
  | "GOOD_LEAD_FOLLOW_UP"
  | "DID_NOT_CONNECT"
  | "BAD_LEAD"
  | "SALE_DONE";

export type DataSource =
  | "leads_on_demand"
  | "meridian_tower"
  | "eden_park"
  | "varah_swamy"
  | "sarjapur_plots";

/** A fully-normalized CRM lead. Every value is a string; "" means unknown. */
export type LeadRecord = { row_index: number } & Record<
  Exclude<CrmField, "crm_status" | "data_source">,
  string
> & {
    crm_status: CrmStatus | "";
    data_source: DataSource | "";
  };

export type SkipReasonCode = "MISSING_CONTACT" | "AI_FAILED" | "EMPTY_ROW";

export interface SkippedRecord {
  row_index: number;
  reason_code: SkipReasonCode;
  reason: string;
  raw: Record<string, string>;
}

export interface ImportSummary {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  durationMs: number;
}

export interface StartEvent {
  type: "start";
  totalRows: number;
  totalBatches: number;
  batchSize: number;
}

export interface BatchEvent {
  type: "batch";
  batchIndex: number;
  processedRows: number;
  totalRows: number;
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

export interface DoneEvent {
  type: "done";
  summary: ImportSummary;
  imported: LeadRecord[];
  skipped: SkippedRecord[];
}

export interface ErrorEvent {
  type: "error";
  code: string;
  message: string;
}

export type ImportEvent = StartEvent | BatchEvent | DoneEvent | ErrorEvent;

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
