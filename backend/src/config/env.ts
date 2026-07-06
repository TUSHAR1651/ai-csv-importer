import { z } from "zod";

// `.finite()` on every numeric field rejects "Infinity"/"1e999" (which would
// otherwise pass `.positive()` and remove the upload size cap).
const EnvSchema = z
  .object({
    PORT: z.coerce.number().finite().int().positive().default(4000),
    FRONTEND_ORIGIN: z.string().default("http://localhost:3000"),
    AI_PROVIDER: z.enum(["gemini", "openai", "anthropic", "mock"]).default("gemini"),
    GEMINI_API_KEY: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().optional(),
    BATCH_SIZE: z.coerce.number().finite().int().min(1).max(100).default(20),
    LLM_CONCURRENCY: z.coerce.number().finite().int().min(1).max(16).default(2),
    MAX_RETRIES: z.coerce.number().finite().int().min(0).max(5).default(2),
    LLM_TIMEOUT_MS: z.coerce.number().finite().int().min(1000).default(60_000),
    MAX_FILE_SIZE_MB: z.coerce.number().finite().positive().default(5),
    MAX_ROWS: z.coerce.number().finite().int().positive().default(2000),
  })
  .superRefine((env, ctx) => {
    const requiredKey = {
      gemini: "GEMINI_API_KEY",
      openai: "OPENAI_API_KEY",
      anthropic: "ANTHROPIC_API_KEY",
      mock: null,
    }[env.AI_PROVIDER];
    if (requiredKey && !env[requiredKey as keyof typeof env]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [requiredKey],
        message: `${requiredKey} is required when AI_PROVIDER=${env.AI_PROVIDER} (use AI_PROVIDER=mock to run without a key)`,
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** Parse + validate environment variables, failing fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Treat a blank/whitespace value (e.g. `MAX_RETRIES=` in .env) as unset, so
  // the schema default applies instead of coercing "" to 0.
  const cleaned: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(source)) {
    cleaned[key] = typeof value === "string" && value.trim() === "" ? undefined : value;
  }
  const result = EnvSchema.safeParse(cleaned);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}
