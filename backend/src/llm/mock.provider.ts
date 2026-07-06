import { CRM_FIELDS, type CrmField } from "../schemas/lead.schema.js";
import { digitsOnly } from "../utils/strings.js";
import type { ExtractRequest, LlmProvider } from "./provider.js";

/**
 * Keyless provider for local demos, integration tests and CI: maps columns
 * onto CRM fields by naive header-keyword matching. It deliberately returns
 * the same raw-JSON-string shape as the real providers so the entire
 * parse → reconcile → normalize pipeline is exercised end to end.
 *
 * This is opt-in dev tooling (AI_PROVIDER=mock), NOT a runtime fallback for
 * failed AI batches.
 */
export class MockProvider implements LlmProvider {
  readonly name = "mock";
  readonly model = "header-similarity-v1";

  async extract(request: ExtractRequest): Promise<string> {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const records = request.rows.map((row) => mapRow(row.row_index, row.data));
    return JSON.stringify({ records });
  }
}

const HEADER_KEYWORDS: Partial<Record<CrmField, string[]>> = {
  created_at: ["created", "date", "time", "submitted", "timestamp"],
  name: ["name", "fullname", "lead", "contact", "user"],
  email: ["email", "mail"],
  mobile_without_country_code: ["phone", "mobile", "contact number", "whatsapp", "tel"],
  company: ["company", "organization", "organisation", "firm", "business"],
  city: ["city", "town"],
  state: ["state", "province", "region"],
  country: ["country", "nation"],
  lead_owner: ["owner", "assigned", "agent", "executive", "rep"],
  crm_status: ["status", "stage", "disposition"],
  crm_note: ["note", "remark", "comment", "feedback"],
  data_source: ["source", "campaign", "project"],
  possession_time: ["possession"],
  description: ["description", "message", "requirement", "query", "question"],
};

const STATUS_KEYWORDS: Array<[string, RegExp]> = [
  ["SALE_DONE", /(sale|closed|won|converted|booked|deal)/i],
  ["BAD_LEAD", /(bad|not int|junk|invalid|wrong|spam|reject)/i],
  ["DID_NOT_CONNECT", /(no answer|busy|unreach|switch|not connect|ringing|rnr)/i],
  ["GOOD_LEAD_FOLLOW_UP", /(follow|interest|call back|callback|warm|resched|demo)/i],
];

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
}

function mapRow(rowIndex: number, data: Record<string, string>): Record<string, unknown> {
  const record: Record<string, unknown> = { row_index: rowIndex };
  for (const field of CRM_FIELDS) record[field] = "";

  const claimed = new Set<string>();
  for (const field of CRM_FIELDS) {
    const keywords = HEADER_KEYWORDS[field];
    if (!keywords) continue;
    for (const [header, value] of Object.entries(data)) {
      if (claimed.has(header) || !value) continue;
      const normalized = normalizeHeader(header);
      if (keywords.some((keyword) => normalized.includes(keyword))) {
        record[field] = value;
        claimed.add(header);
        break;
      }
    }
  }

  // Peel an international dialing prefix off the phone, LLM-style.
  const phone = String(record.mobile_without_country_code ?? "");
  const prefixed = phone.trim().match(/^(?:\+|00)(\d{1,3})[\s-]?(.+)$/);
  if (prefixed && digitsOnly(prefixed[2] ?? "").length >= 7) {
    record.country_code = `+${prefixed[1]}`;
    record.mobile_without_country_code = prefixed[2];
  }

  const status = String(record.crm_status ?? "");
  if (status) {
    const match = STATUS_KEYWORDS.find(([, pattern]) => pattern.test(status));
    if (match) {
      record.crm_status = match[0];
    } else {
      record.crm_status = "";
      record.crm_note = [record.crm_note, `status: ${status}`].filter(Boolean).join(" | ");
    }
  }

  return record;
}
