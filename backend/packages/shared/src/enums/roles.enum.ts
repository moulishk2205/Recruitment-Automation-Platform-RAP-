/**
 * Platform roles.
 *
 * These are the authoritative role identifiers used across the backend and
 * embedded in the JWT. The frontend RBAC layer (lib/rbac/permissions.ts)
 * recognises a subset (RECRUITER, EMPLOYER, CANDIDATE, SUPPORT, ADMIN,
 * SUPER_ADMIN); the additional operational roles below (RESOURCE_MANAGER,
 * ACCOUNT_MANAGER, AUDITOR) drive the recruitment workflow authorization gates
 * described in the RAP spec and are surfaced to the frontend as needed.
 */
export enum Role {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  SUPPORT = 'SUPPORT',
  RECRUITER = 'RECRUITER',
  RESOURCE_MANAGER = 'RESOURCE_MANAGER',
  RECRUITING_MANAGER = 'RECRUITING_MANAGER',
  ACCOUNT_MANAGER = 'ACCOUNT_MANAGER',
  EMPLOYER = 'EMPLOYER',
  CANDIDATE = 'CANDIDATE',
  AUDITOR = 'AUDITOR',
}

export const ALL_ROLES: readonly Role[] = Object.values(Role);

/** Roles the current frontend build understands directly. */
export const FRONTEND_ROLES: readonly Role[] = [
  Role.RECRUITER,
  Role.EMPLOYER,
  Role.CANDIDATE,
  Role.SUPPORT,
  Role.ADMIN,
  Role.SUPER_ADMIN,
];
