import type { AuthUser } from "@/lib/auth/types";
import { ROLES } from "@/lib/rbac/permissions";

/**
 * Development-only preview mode.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS IS
 * ---------------------------------------------------------------------------
 * A local escape hatch that lets a developer open protected Recruiter Portal
 * screens while the backend does not exist yet. It satisfies the *route
 * guards* so the shell, navigation, and layout can be built and inspected.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS IS EMPHATICALLY NOT
 * ---------------------------------------------------------------------------
 * It does not fabricate anything the real system would produce:
 *
 *   - No JWT is minted. `tokenStore` stays empty, so no request ever carries a
 *     forged Authorization header.
 *   - No API call is intercepted, stubbed, or answered. The service layer keeps
 *     throwing `ServiceUnavailableError` / `NotImplementedError`, so every data
 *     surface still renders its genuine backend-pending state.
 *   - No business data exists here — no candidates, requirements, interviews,
 *     or metrics. Only an identity placeholder, and a deliberately synthetic
 *     one: "Development Preview" is not a plausible person and must never be
 *     replaced with one.
 *
 * The consequence is intentional: in preview mode you see the real chrome
 * wrapped around the real empty states. Nothing on screen is a lie.
 *
 * ---------------------------------------------------------------------------
 * HOW IT IS KEPT OUT OF PRODUCTION
 * ---------------------------------------------------------------------------
 * This file is never part of a production bundle. `next.config.ts` aliases
 * this module to `dev-preview.stub.ts` whenever NODE_ENV is not "development",
 * so the code below — including the identity placeholder and every string in
 * it — is absent from the production build rather than merely switched off.
 *
 * Relying on `if (process.env.NODE_ENV === "development")` alone is not
 * sufficient: the guard evaluates to `false` correctly, but bundlers do not
 * reliably constant-fold an exported binding across module boundaries, so the
 * bypass code still ships. Verified by grepping `.next/` after a build.
 */

const IS_DEVELOPMENT = process.env.NODE_ENV === "development";
const OPT_IN = process.env.NEXT_PUBLIC_DEV_PREVIEW === "true";

/** The single switch every preview-mode branch is gated on. */
export const isDevPreviewEnabled: boolean = IS_DEVELOPMENT && OPT_IN;

/**
 * Identity placeholder used only to satisfy guards and render the shell.
 *
 * Intentionally not a persona. If this ever starts to look like a real
 * recruiter with a real-sounding name, company, or avatar, the boundary this
 * module exists to protect has been crossed.
 *
 * Returns `null` when preview mode is off so callers cannot use it by accident.
 */
export function getDevPreviewUser(): AuthUser | null {
  if (!isDevPreviewEnabled) return null;

  return {
    id: "dev-preview-session",
    email: "developer@localhost",
    firstName: "Development",
    lastName: "Preview",
    avatarUrl: null,
    roles: [ROLES.RECRUITER],
    organizationId: null,
    jobTitle: "Local development session",
    mfaEnabled: false,
  };
}
