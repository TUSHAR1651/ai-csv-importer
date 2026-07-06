import Papa from "papaparse";

/** Matches the backend's MAX_ROWS default; the server stays authoritative. */
export const PREVIEW_ROW_LIMIT = 2000;

export interface CsvPreview {
  headers: string[];
  rows: string[][];
  /** True when the file has more data rows than the preview keeps. */
  truncated: boolean;
}

/**
 * Client-side parse for the preview table ONLY. On confirm, the untouched
 * File object is uploaded and the backend re-parses it authoritatively —
 * this result is never sent anywhere.
 */
export function parseCsvPreview(file: File): Promise<CsvPreview> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: "greedy",
      preview: PREVIEW_ROW_LIMIT + 2, // header + limit + 1 to detect truncation
      complete: ({ data }) => {
        const [headerRow, ...rows] = data;
        if (!headerRow || headerRow.every((cell) => !cell.trim())) {
          reject(new Error("This file does not look like a CSV with a header row."));
          return;
        }
        resolve({
          headers: headerRow.map((cell, i) => cell.trim() || `column_${i + 1}`),
          rows: rows.slice(0, PREVIEW_ROW_LIMIT),
          truncated: rows.length > PREVIEW_ROW_LIMIT,
        });
      },
      error: (error) => reject(new Error(`Could not parse CSV: ${error.message}`)),
    });
  });
}
