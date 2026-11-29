import { z } from "zod";

/**
 * Validated public environment.
 *
 * Next.js inlines `NEXT_PUBLIC_*` at build time, so each variable must be
 * referenced by its full literal name — destructuring `process.env` does not
 * work in the browser bundle.
 */
const envSchema = z.object({
  /** Empty until the NestJS backend exists; the API layer treats "" as offline. */
  apiBaseUrl: z.string().default(""),
  apiTimeoutMs: z.coerce.number().int().positive().default(30_000),
  appUrl: z.string().url().default("http://localhost:3000"),
  sessionIdleTimeoutMinutes: z.coerce.number().int().positive().default(30),
  tokenRefreshLeewaySeconds: z.coerce.number().int().nonnegative().default(60),
  enableQueryDevtools: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const parsed = envSchema.safeParse({
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
  apiTimeoutMs: process.env.NEXT_PUBLIC_API_TIMEOUT_MS,
  appUrl: process.env.NEXT_PUBLIC_APP_URL,
  sessionIdleTimeoutMinutes: process.env.NEXT_PUBLIC_SESSION_IDLE_TIMEOUT_MINUTES,
  tokenRefreshLeewaySeconds: process.env.NEXT_PUBLIC_TOKEN_REFRESH_LEEWAY_SECONDS,
  enableQueryDevtools: process.env.NEXT_PUBLIC_ENABLE_QUERY_DEVTOOLS,
});

if (!parsed.success) {
  throw new Error(
    `Invalid public environment configuration:\n${JSON.stringify(
      parsed.error.flatten().fieldErrors,
      null,
      2,
    )}`,
  );
}

export const env = parsed.data;

/**
 * True once a backend base URL is configured. Until then the service layer
 * short-circuits and screens render their "backend unavailable" state rather
 * than issuing doomed network calls.
 */
export const isBackendConfigured = env.apiBaseUrl.trim().length > 0;
