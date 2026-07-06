import { CRM_FIELDS, type LeadRecord, type SkippedRecord } from "./types";

/** RFC 4180 quoting. Values are already single-line (backend escapes \n). */
export function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsvString(headers: string[], rows: string[][]): string {
  return [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

function triggerDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Download imported leads as a GrowEasy-format CSV (the 15 CRM columns). */
export function downloadImportedCsv(records: LeadRecord[]): void {
  const rows = records.map((record) => CRM_FIELDS.map((field) => String(record[field] ?? "")));
  triggerDownload("groweasy_leads.csv", toCsvString([...CRM_FIELDS], rows));
}

/** Download skipped rows with their reasons and original data. */
export function downloadSkippedCsv(records: SkippedRecord[]): void {
  const rows = records.map((record) => [
    String(record.row_index + 1),
    record.reason_code,
    record.reason,
    JSON.stringify(record.raw),
  ]);
  triggerDownload("skipped_rows.csv", toCsvString(["row", "reason_code", "reason", "original_data"], rows));
}
