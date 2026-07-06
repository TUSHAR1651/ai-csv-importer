import type { ApiError, ImportEvent } from "./types";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/**
 * Upload the CSV and yield NDJSON progress events as they stream in.
 *
 * Non-2xx responses (pre-stream validation) throw an ApiRequestError with the
 * backend's error code. A stream that ends without a terminal "done"/"error"
 * event is the caller's job to detect — this generator just ends.
 */
export async function* importCsv(
  file: File,
  signal?: AbortSignal,
): AsyncGenerator<ImportEvent, void, undefined> {
  const form = new FormData();
  form.append("file", file);

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/import`, { method: "POST", body: form, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiRequestError(
      "NETWORK",
      `Could not reach the import API at ${API_URL}. Is the backend running?`,
    );
  }

  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = `Import request failed (HTTP ${response.status})`;
    try {
      const body = (await response.json()) as ApiError;
      code = body.error.code;
      message = body.error.message;
    } catch {
      // non-JSON error body; keep the generic message
    }
    throw new ApiRequestError(code, message);
  }

  if (!response.body) {
    throw new ApiRequestError("NO_BODY", "The server returned an empty response stream");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const drainLines = function* (): Generator<ImportEvent> {
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as ImportEvent;
      newline = buffer.indexOf("\n");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    yield* drainLines();
  }
  buffer += decoder.decode();
  yield* drainLines();
  const tail = buffer.trim();
  if (tail) yield JSON.parse(tail) as ImportEvent;
}
