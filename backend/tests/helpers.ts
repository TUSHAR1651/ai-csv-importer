import { CRM_FIELDS, type LlmRecord } from "../src/schemas/lead.schema.js";

/** Build a fully-populated LlmRecord with "" defaults and given overrides. */
export function llmRecord(rowIndex: number, overrides: Partial<LlmRecord> = {}): LlmRecord {
  const base = Object.fromEntries(CRM_FIELDS.map((field) => [field, ""])) as Record<
    (typeof CRM_FIELDS)[number],
    string
  >;
  return { row_index: rowIndex, ...base, ...overrides } as LlmRecord;
}
