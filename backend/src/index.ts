import "dotenv/config";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const app = await createApp(env);

  const server = app.listen(env.PORT, () => {
    console.log(
      `[api] listening on :${env.PORT} (provider=${env.AI_PROVIDER}, batch=${env.BATCH_SIZE}, concurrency=${env.LLM_CONCURRENCY})`,
    );
  });

  const shutdown = (signal: string) => {
    console.log(`[api] ${signal} received, shutting down`);
    server.close(() => process.exit(0));
    // In-flight imports can stream for a while; don't hang the deploy.
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error) => {
  console.error("[api] failed to start:", error instanceof Error ? error.message : error);
  process.exit(1);
});
