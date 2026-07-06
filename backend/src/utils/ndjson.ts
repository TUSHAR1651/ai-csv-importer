import type { Response } from "express";

export interface NdjsonWriter {
  write(event: unknown): void;
  end(): void;
  /** True once headers (and therefore a 200 status) have been sent. */
  readonly started: boolean;
}

/**
 * Newline-delimited JSON writer over an Express response.
 *
 * Headers are flushed on the first write so proxies commit the stream early;
 * `X-Accel-Buffering: no` and `Cache-Control: no-cache` keep intermediaries
 * from buffering progress events.
 */
export function createNdjsonWriter(res: Response): NdjsonWriter {
  let started = false;

  return {
    get started() {
      return started;
    },
    write(event: unknown) {
      if (res.writableEnded) return;
      if (!started) {
        started = true;
        res.status(200);
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders();
      }
      res.write(`${JSON.stringify(event)}\n`);
    },
    end() {
      if (!res.writableEnded) res.end();
    },
  };
}
