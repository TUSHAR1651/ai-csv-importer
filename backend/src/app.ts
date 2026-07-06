import cors from "cors";
import express, { type Express } from "express";
import type { Env } from "./config/env.js";
import { createProvider, type LlmProvider } from "./llm/provider.js";
import { makeErrorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { makeHealthRouter } from "./routes/health.route.js";
import { makeImportRouter } from "./routes/import.route.js";
import { corsOrigin } from "./utils/cors.js";

/**
 * Assemble the Express app. Deliberately no compression middleware — it
 * would buffer the NDJSON progress stream and defeat live progress.
 */
export async function createApp(
  env: Env,
  providerOverride?: LlmProvider,
): Promise<Express> {
  const provider = providerOverride ?? (await createProvider(env));

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: corsOrigin(env.FRONTEND_ORIGIN) }));

  app.use("/api", makeHealthRouter(provider));
  app.use("/api", makeImportRouter(env, provider));

  app.use(notFoundHandler);
  app.use(makeErrorHandler(env));
  return app;
}
