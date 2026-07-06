import {
  CRM_FIELDS,
  CRM_STATUSES,
  DATA_SOURCES,
  type CrmStatus,
  type DataSource,
  type LlmRecord,
} from "../schemas/lead.schema.js";
import type { LeadRecord } from "../types/events.js";
import {
  digitsOnly,
  escapeNewlines,
  expandScientificNotation,
  isPlausiblePhone,
  looksLikeEmail,
  splitEmails,
  splitPhones,
} from "../utils/strings.js";

/**
 * Deterministic normalization of an LLM-extracted record.
 *
 * The model is treated as a *mapper*, never an authority: every rule from the
 * spec (status/source enums, date parseability, first-email/first-mobile with
 * the rest moved to crm_note, single-line CSV safety) is re-enforced here in
 * plain code so a hallucinated value can never corrupt an import.
 */
export function normalizeRecord(raw: LlmRecord): LeadRecord {
  const noteParts: string[] = [];
  const get = (field: (typeof CRM_FIELDS)[number]) => (raw[field] ?? "").trim();

  // --- created_at: must survive `new Date(value)` -------------------------
  let createdAt = get("created_at");
  if (createdAt && Number.isNaN(new Date(createdAt).getTime())) {
    noteParts.push(`original date: ${createdAt}`);
    createdAt = "";
  }

  // --- email: first wins, the rest are preserved in crm_note --------------
  const emails = splitEmails(get("email"));
  const email = emails[0] ?? "";
  if (emails.length > 1) noteParts.push(`other emails: ${emails.slice(1).join(", ")}`);

  // --- mobile: expand Excel scientific notation, first plausible wins -----
  const mobileRaw = expandScientificNotation(get("mobile_without_country_code"));
  const mobiles = splitPhones(mobileRaw);
  let mobile = mobiles[0] ?? "";
  if (mobiles.length > 1) noteParts.push(`other mobiles: ${mobiles.slice(1).join(", ")}`);

  // --- country code: canonicalize to "+NN" when it is a dialing code ------
  let countryCode = get("country_code");
  if (/^\+?\d{1,4}$/.test(countryCode)) countryCode = `+${digitsOnly(countryCode)}`;

  // Strip formatting noise from the mobile itself ("p:+91-98765 43210" etc.).
  if (mobile) {
    // Drop separators, any leading non-phone junk, and a leading "+".
    const cleaned = mobile
      .replace(/[\s\-().]/g, "")
      .replace(/^[^+\d]+/, "")
      .replace(/^\+/, "");
    // Peel a leading dialing code the model left on the number, whether or
    // not it carried a "+" — compare on digits so "+91" matches "91987...".
    const codeDigits = digitsOnly(countryCode);
    mobile =
      codeDigits && cleaned.startsWith(codeDigits) && cleaned.length > codeDigits.length + 6
        ? cleaned.slice(codeDigits.length)
        : cleaned;
  }

  // --- crm_status: strict enum; unknown values downgraded into the note ---
  const statusRaw = get("crm_status");
  const status = matchStatus(statusRaw);
  if (statusRaw && !status) noteParts.push(`status: ${statusRaw}`);

  // --- data_source: strict enum; spec says blank when unsure --------------
  const dataSource = matchDataSource(get("data_source"));

  const crmNote = [get("crm_note"), ...noteParts].filter(Boolean).join(" | ");

  const record: LeadRecord = {
    row_index: raw.row_index,
    created_at: createdAt,
    name: get("name"),
    email,
    country_code: countryCode,
    mobile_without_country_code: mobile,
    company: get("company"),
    city: get("city"),
    state: get("state"),
    country: get("country"),
    lead_owner: get("lead_owner"),
    crm_status: status ?? "",
    crm_note: crmNote,
    data_source: dataSource ?? "",
    possession_time: get("possession_time"),
    description: get("description"),
  };

  // Last step: no field may introduce a raw line break into a CSV row.
  for (const field of CRM_FIELDS) {
    record[field] = escapeNewlines(String(record[field]).trim()) as never;
  }
  return record;
}

function matchStatus(value: string): CrmStatus | undefined {
  if (!value) return undefined;
  const canonical = value
    .toUpperCase()
    .replace(/[\s\-]+/g, "_")
    .replace(/[^A-Z_]/g, "");
  return CRM_STATUSES.find((s) => s === canonical);
}

function matchDataSource(value: string): DataSource | undefined {
  if (!value) return undefined;
  const canonical = value
    .toLowerCase()
    .replace(/[\s\-]+/g, "_")
    .replace(/[^a-z_]/g, "");
  return DATA_SOURCES.find((s) => s === canonical);
}

export interface SkipDecision {
  skip: boolean;
  reason?: string;
}

/**
 * Spec rule: a record with neither an email nor a mobile number is skipped.
 * This is decided here — server-side, deterministically — not by the model.
 */
export function applySkipRule(record: LeadRecord): SkipDecision {
  const hasEmail = looksLikeEmail(record.email);
  const hasMobile = isPlausiblePhone(record.mobile_without_country_code);
  if (hasEmail || hasMobile) return { skip: false };
  return {
    skip: true,
    reason: "Record has neither a valid email address nor a mobile number",
  };
}
