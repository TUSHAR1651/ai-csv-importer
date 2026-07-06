import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import type { Env } from "../config/env.js";
import type { ApiError } from "../types/events.js";

/** An expected, user-facing failure with a stable machine-readable code. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  const body: ApiError = {
    error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` },
  };
  res.status(404).json(body);
}

export function makeErrorHandler(env: Env) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    // If the NDJSON stream already opened, a JSON error body would corrupt it;
    // the controller has its own in-stream error event for that phase.
    if (res.headersSent) {
      res.end();
      return;
    }

    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      respond(res, 413, "FILE_TOO_LARGE", `Maximum file size is ${env.MAX_FILE_SIZE_MB} MB`);
      return;
    }
    if (err instanceof AppError) {
      respond(res, err.status, err.code, err.message);
      return;
    }

    console.error("[error]", err);
    respond(res, 500, "INTERNAL", "Something went wrong while processing the request");
  };
}

function respond(res: Response, status: number, code: string, message: string): void {
  const body: ApiError = { error: { code, message } };
  res.status(status).json(body);
}
