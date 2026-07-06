import { z } from "zod";

/** The 15 GrowEasy CRM fields, in canonical column order. */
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

export const CRM_STATUSES = [
  "GOOD_LEAD_FOLLOW_UP",
  "DID_NOT_CONNECT",
  "BAD_LEAD",
  "SALE_DONE",
] as const;

export type CrmStatus = (typeof CRM_STATUSES)[number];

export const DATA_SOURCES = [
  "leads_on_demand",
  "meridian_tower",
  "eden_park",
  "varah_swamy",
  "sarjapur_plots",
] as const;

export type DataSource = (typeof DATA_SOURCES)[number];

/**
 * Lenient coercion for LLM output: models occasionally emit numbers, booleans,
 * nulls or nested values where we asked for strings. Missing keys become "".
 */
function toStringValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

const coercedString = z.preprocess(toStringValue, z.string());

const llmRecordShape = Object.fromEntries(
  CRM_FIELDS.map((field) => [field, coercedString]),
) as Record<CrmField, typeof coercedString>;

/**
 * One record as returned by the LLM. Deliberately forgiving — everything
 * semantic (enums, dates, skip rules) is enforced later by the normalizer,
 * never trusted from the model.
 */
export const LlmRecordSchema = z.object({
  row_index: z.coerce.number().int().nonnegative(),
  ...llmRecordShape,
});

export type LlmRecord = z.infer<typeof LlmRecordSchema>;

/** Envelope the model must return for a batch. */
export const LlmEnvelopeSchema = z.object({
  records: z.array(LlmRecordSchema),
});

export type LlmEnvelope = z.infer<typeof LlmEnvelopeSchema>;

/**
 * JSON Schema equivalent of the envelope, handed to providers that support
 * native structured output (Gemini responseSchema, OpenAI json_schema,
 * Anthropic tool input_schema).
 */
export function llmEnvelopeJsonSchema(): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    row_index: {
      type: "integer",
      description: "The row_index of the input row this record was extracted from",
    },
  };
  for (const field of CRM_FIELDS) {
    properties[field] = { type: "string" };
  }
  return {
    type: "object",
    properties: {
      records: {
        type: "array",
        items: {
          type: "object",
          properties,
          required: ["row_index", ...CRM_FIELDS],
          additionalProperties: false,
        },
      },
    },
    required: ["records"],
    additionalProperties: false,
  };
}
