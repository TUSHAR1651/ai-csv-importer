import { Router } from "express";
import type { LlmProvider } from "../llm/provider.js";

export function makeHealthRouter(provider: LlmProvider): Router {
  const router = Router();
  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      provider: provider.name,
      model: provider.model,
      uptime: Math.round(process.uptime()),
    });
  });
  return router;
}
