import { z } from "zod";

import { ROLES, type Permission, type Role } from "@/lib/rbac/permissions";

/**
 * Must list every role the backend can emit (`packages/shared/src/enums/roles.enum.ts`).
 * A missing member fails the whole user list at parse time, not just that row.
 */
export const roleSchema = z.enum([
  ROLES.RECRUITER,
  ROLES.RESOURCE_MANAGER,
  ROLES.ACCOUNT_MANAGER,
  ROLES.EMPLOYER,
  ROLES.CANDIDATE,
  ROLES.SUPPORT,
  ROLES.AUDITOR,
  ROLES.ADMIN,
  ROLES.SUPER_ADMIN,
]);

/** Authenticated user as returned by `GET /auth/me`. */
export const authUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().url().nullable().optional(),
  roles: z.array(roleSchema).min(1),
  /** Optional per-user grants that override the role map. */
  permissions: z.array(z.string()).optional(),
  organizationId: z.string().nullable().optional(),
  jobTitle: z.string().nullable().optional(),
  mfaEnabled: z.boolean().default(false),
});

export type AuthUser = z.infer<typeof authUserSchema>;

/**
 * Response from `POST /auth/login` and `POST /auth/refresh`.
 *
 * The refresh token is intentionally absent: the backend sets it as an
 * httpOnly, SameSite cookie that JavaScript cannot read, which is what keeps
 * it out of reach of XSS.
 */
export const authTokensSchema = z.object({
  accessToken: z.string().min(1),
  /** Access-token lifetime in seconds. */
  expiresIn: z.number().int().positive(),
  tokenType: z.literal("Bearer").default("Bearer"),
});

export type AuthTokens = z.infer<typeof authTokensSchema>;

export const loginResponseSchema = z.object({
  user: authUserSchema,
  /** Null while a second factor is still owed: no session exists yet. */
  tokens: authTokensSchema.nullable(),
  /** Set when the backend requires a second factor before issuing a session. */
  mfaRequired: z.boolean().default(false),
  mfaChallengeId: z.string().nullable().optional(),
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;

/**
 * What a password sign-in produced. Either the session is open, or the
 * account has MFA on and the backend issued a challenge to answer first.
 */
export type LoginOutcome =
  | { readonly kind: "session" }
  | { readonly kind: "mfa"; readonly challengeId: string; readonly email: string };

export interface AuthSession {
  readonly user: AuthUser;
  readonly permissions: ReadonlySet<Permission>;
  readonly roles: readonly Role[];
}

export type AuthStatus = "initialising" | "authenticated" | "unauthenticated";

export function fullName(user: Pick<AuthUser, "firstName" | "lastName">): string {
  return `${user.firstName} ${user.lastName}`.trim();
}

export function initials(user: Pick<AuthUser, "firstName" | "lastName">): string {
  return `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase();
}
