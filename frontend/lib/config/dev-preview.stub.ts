import type { AuthUser } from "@/lib/auth/types";

/**
 * Production stand-in for `dev-preview.ts`.
 *
 * `next.config.ts` aliases the real module to this one for every non-development
 * build, so preview-mode code never reaches a production bundle. Keep the
 * exported surface identical to the real module — and keep it inert.
 */

export const isDevPreviewEnabled = false as const;

export function getDevPreviewUser(): AuthUser | null {
  return null;
}
