import { Router } from "express";
import multer from "multer";
import type { Env } from "../config/env.js";
import { makeImportHandler } from "../controllers/import.controller.js";
import type { LlmProvider } from "../llm/provider.js";

export function makeImportRouter(env: Env, provider: LlmProvider): Router {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      // Must be an integer: busboy silently truncates (instead of erroring
      // with LIMIT_FILE_SIZE) when given a fractional byte limit.
      fileSize: Math.floor(env.MAX_FILE_SIZE_MB * 1024 * 1024),
      files: 1,
    },
  });

  const router = Router();
  router.post("/import", upload.single("file"), makeImportHandler(env, provider));
  return router;
}
