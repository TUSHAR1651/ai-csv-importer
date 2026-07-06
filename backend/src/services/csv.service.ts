import { parse } from "csv-parse/sync";
import { stripBom } from "../utils/strings.js";

export interface ParsedCsv {
  headers: string[];
  /** One record per data row, keyed by (deduplicated) header name. */
  rows: Record<string, string>[];
}

export class CsvParseError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CsvParseError";
  }
}

const CANDIDATE_DELIMITERS = [",", ";", "\t", "|"] as const;

/**
 * Guess the delimiter by counting candidates in the first line, ignoring
 * anything inside double quotes. Ties resolve in favor of the comma.
 * (csv-parse does not auto-detect delimiters.)
 */
export function sniffDelimiter(firstLine: string): string {
  const counts = new Map<string, number>(CANDIDATE_DELIMITERS.map((d) => [d, 0]));
  let inQuotes = false;
  for (const char of firstLine) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let best: string = ",";
  let bestCount = counts.get(",") ?? 0;
  for (const [delimiter, count] of counts) {
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Make headers usable as record keys: trim, name empty ones (`column_3`),
 * and dedupe repeats (`phone`, `phone_2`) so no cell is silently dropped.
 */
export function normalizeHeaders(rawHeaders: string[]): string[] {
  // `used` tracks every EMITTED key, so a generated suffix like "phone_2"
  // can never silently collide with a later literal "phone_2" header and
  // overwrite its column — the colliding one is bumped again instead.
  const used = new Set<string>();
  return rawHeaders.map((raw, index) => {
    const base = raw.trim() || `column_${index + 1}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) candidate = `${base}_${suffix++}`;
    used.add(candidate);
    return candidate;
  });
}

/** Parse an uploaded CSV buffer into header-keyed records. Never trusts layout. */
export function parseCsvBuffer(buffer: Buffer): ParsedCsv {
  const text = stripBom(buffer.toString("utf8"));
  if (!text.trim()) throw new CsvParseError("File is empty");

  const firstLine = text.slice(0, text.indexOf("\n") === -1 ? undefined : text.indexOf("\n"));
  const delimiter = sniffDelimiter(firstLine);

  let grid: string[][];
  try {
    grid = parse(text, {
      delimiter,
      columns: false,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
      trim: false,
    }) as string[][];
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CsvParseError(`Could not parse file as CSV: ${detail}`, { cause: error });
  }

  if (grid.length === 0) throw new CsvParseError("File is empty");

  const headers = normalizeHeaders(grid[0] ?? []);
  if (headers.length === 0) throw new CsvParseError("CSV has no header columns");

  const rows = grid.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, i) => {
      record[header] = (cells[i] ?? "").trim();
    });
    return record;
  });

  return { headers, rows };
}

/** True when every cell of the row is empty — not worth an LLM call. */
export function isEmptyRow(row: Record<string, string>): boolean {
  return Object.values(row).every((value) => value === "");
}
