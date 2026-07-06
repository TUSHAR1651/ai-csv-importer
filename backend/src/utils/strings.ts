/** Small pure string helpers shared across services. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Escape literal line breaks so a record always fits a single CSV row. */
export function escapeNewlines(value: string): string {
  return value.replace(/\r\n|\r|\n/g, "\\n");
}

/** Remove a ```json ... ``` (or plain ```) fence some models wrap output in. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1] ?? trimmed;
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function looksLikeEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** Split a cell that may contain several email addresses. */
export function splitEmails(value: string): string[] {
  return value
    .split(/[,;\s/|]+/)
    .map((part) => part.trim())
    .filter(looksLikeEmail);
}

/**
 * Split a cell that may contain several phone numbers. Separators are
 * commas/semicolons/slashes/newlines — NOT single spaces, which legitimately
 * appear inside one number ("+91 98765 43210").
 */
export function splitPhones(value: string): string[] {
  return value
    .split(/[,;/|\n]+|\s{3,}/)
    .map((part) => part.trim())
    .filter((part) => digitsOnly(part).length >= 7);
}

/**
 * Expand Excel scientific notation ("9.19876543E+11") into a plain digit
 * string. Returns the input unchanged when it is not scientific notation.
 */
export function expandScientificNotation(value: string): string {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?[eE]\+?\d+$/.test(trimmed)) return value;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return value;
  return num.toFixed(0);
}
