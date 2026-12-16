/**
 * Role-Based Access Control vocabulary.
 *
 * Roles come from the backend inside the JWT; permissions are derived here so
 * the UI can gate individual controls without a round-trip. The backend remains
 * the authority — everything here is defence-in-depth for presentation only,
 * and must never be the sole check on a privileged operation.
 */

export const ROLES = {
  RECRUITER: "RECRUITER",
  /** Operations / resourcing — Phase 2 portal. */
  RESOURCE_MANAGER: "RESOURCE_MANAGER",
  /** Client-facing account ownership — Phase 4 portal. */
  ACCOUNT_MANAGER: "ACCOUNT_MANAGER",
  EMPLOYER: "EMPLOYER",
  CANDIDATE: "CANDIDATE",
  SUPPORT: "SUPPORT",
  /** Read-only compliance oversight. */
  AUDITOR: "AUDITOR",
  ADMIN: "ADMIN",
  SUPER_ADMIN: "SUPER_ADMIN",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/**
 * Permissions are `<domain>:<action>` strings.
 * Keep them granular — coarse permissions are the thing you cannot un-ship.
 */
export const PERMISSIONS = {
  // Requirements
  REQUIREMENT_VIEW: "requirement:view",
  REQUIREMENT_CREATE: "requirement:create",
  REQUIREMENT_UPDATE: "requirement:update",
  REQUIREMENT_DELETE: "requirement:delete",
  REQUIREMENT_CLOSE: "requirement:close",

  // Candidates
  CANDIDATE_VIEW: "candidate:view",
  CANDIDATE_CREATE: "candidate:create",
  CANDIDATE_UPDATE: "candidate:update",
  CANDIDATE_CONTACT: "candidate:contact",

  // Sourcing / AI
  SOURCING_RUN: "sourcing:run",
  AI_MATCH_VIEW: "ai:match:view",
  AI_MATCH_OVERRIDE: "ai:match:override",

  // Pipeline & submissions
  SUBMISSION_REVIEW: "submission:review",
  SUBMISSION_APPROVE: "submission:approve",
  REQUIREMENT_ASSIGN: "requirement:assign",
  PIPELINE_VIEW: "pipeline:view",
  PIPELINE_MOVE: "pipeline:move",
  SUBMISSION_VIEW: "submission:view",
  SUBMISSION_CREATE: "submission:create",

  // Interviews
  INTERVIEW_VIEW: "interview:view",
  INTERVIEW_SCHEDULE: "interview:schedule",
  INTERVIEW_CANCEL: "interview:cancel",

  // Offers
  OFFER_VIEW: "offer:view",
  OFFER_CREATE: "offer:create",
  OFFER_APPROVE: "offer:approve",

  // Reporting
  REPORT_VIEW: "report:view",
  REPORT_EXPORT: "report:export",
  /** Imported client-submission history. Management only: ADMIN and SUPER_ADMIN. */
  SUBMISSION_HISTORY_VIEW: "submission_history:view",

  // Administration
  USER_VIEW: "user:view",
  USER_MANAGE: "user:manage",
  CONFIG_MANAGE: "config:manage",
  BILLING_VIEW: "billing:view",
  BILLING_MANAGE: "billing:manage",
  NOTIFICATION_VIEW: "notification:view",
  INTEGRATION_VIEW: "integration:view",
  ROLE_MANAGE: "role:manage",
  AUDIT_VIEW: "audit:view",
  SETTINGS_MANAGE: "settings:manage",

  // Operations (SLA / escalation / teams)
  SLA_VIEW: "sla:view",
  SLA_MANAGE: "sla:manage",
  ESCALATION_VIEW: "escalation:view",
  ESCALATION_MANAGE: "escalation:manage",
  TEAM_VIEW: "team:view",
  TEAM_MANAGE: "team:manage",
  ACCOUNT_VIEW: "account:view",
  ACCOUNT_MANAGE: "account:manage",
  AI_VIEW: "ai:view",
  AI_RUN: "ai:run",
  AI_MANAGE: "ai:manage",
  ANALYTICS_READ: "analytics:read",

  // Support
  TICKET_VIEW: "ticket:view",
  TICKET_MANAGE: "ticket:manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const RECRUITER_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.REQUIREMENT_CREATE,
  PERMISSIONS.REQUIREMENT_UPDATE,
  PERMISSIONS.REQUIREMENT_CLOSE,
  PERMISSIONS.CANDIDATE_VIEW,
  PERMISSIONS.CANDIDATE_CREATE,
  PERMISSIONS.CANDIDATE_UPDATE,
  PERMISSIONS.CANDIDATE_CONTACT,
  PERMISSIONS.SOURCING_RUN,
  PERMISSIONS.AI_MATCH_VIEW,
  PERMISSIONS.AI_MATCH_OVERRIDE,
  PERMISSIONS.PIPELINE_VIEW,
  PERMISSIONS.PIPELINE_MOVE,
  PERMISSIONS.SUBMISSION_VIEW,
  PERMISSIONS.SUBMISSION_CREATE,
  PERMISSIONS.INTERVIEW_VIEW,
  PERMISSIONS.INTERVIEW_SCHEDULE,
  PERMISSIONS.INTERVIEW_CANCEL,
  PERMISSIONS.OFFER_VIEW,
  PERMISSIONS.OFFER_CREATE,
  PERMISSIONS.REPORT_VIEW,
  PERMISSIONS.REPORT_EXPORT,
];

const EMPLOYER_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.REQUIREMENT_CREATE,
  PERMISSIONS.CANDIDATE_VIEW,
  PERMISSIONS.SUBMISSION_VIEW,
  PERMISSIONS.INTERVIEW_VIEW,
  PERMISSIONS.OFFER_VIEW,
  PERMISSIONS.OFFER_APPROVE,
  PERMISSIONS.REPORT_VIEW,
];

const CANDIDATE_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.INTERVIEW_VIEW,
  PERMISSIONS.OFFER_VIEW,
];

const SUPPORT_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.TICKET_VIEW,
  PERMISSIONS.TICKET_MANAGE,
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.CANDIDATE_VIEW,
];

/** Resource / delivery manager — oversees pipelines and workload. */
const RESOURCE_MANAGER_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.SLA_VIEW,
  PERMISSIONS.SLA_MANAGE,
  PERMISSIONS.ESCALATION_VIEW,
  PERMISSIONS.ESCALATION_MANAGE,
  PERMISSIONS.TEAM_VIEW,
  PERMISSIONS.ANALYTICS_READ,
  PERMISSIONS.AI_VIEW,
  PERMISSIONS.SUBMISSION_REVIEW,
  PERMISSIONS.SUBMISSION_APPROVE,
  PERMISSIONS.REQUIREMENT_ASSIGN,
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.REQUIREMENT_UPDATE,
  PERMISSIONS.CANDIDATE_VIEW,
  PERMISSIONS.PIPELINE_VIEW,
  PERMISSIONS.PIPELINE_MOVE,
  PERMISSIONS.SUBMISSION_VIEW,
  PERMISSIONS.INTERVIEW_VIEW,
  PERMISSIONS.REPORT_VIEW,
  PERMISSIONS.REPORT_EXPORT,
];

/** Account manager — owns the client relationship. */
const ACCOUNT_MANAGER_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.REQUIREMENT_CREATE,
  PERMISSIONS.CANDIDATE_VIEW,
  PERMISSIONS.SUBMISSION_VIEW,
  PERMISSIONS.INTERVIEW_VIEW,
  PERMISSIONS.OFFER_VIEW,
  PERMISSIONS.REPORT_VIEW,
  PERMISSIONS.REPORT_EXPORT,
  PERMISSIONS.BILLING_VIEW,
];

/** Auditor — read-only oversight, no mutation anywhere. */
const AUDITOR_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.REQUIREMENT_VIEW,
  PERMISSIONS.CANDIDATE_VIEW,
  PERMISSIONS.SUBMISSION_VIEW,
  PERMISSIONS.REPORT_VIEW,
];

const ADMIN_PERMISSIONS: readonly Permission[] = [
  ...RECRUITER_PERMISSIONS,
  ...SUPPORT_PERMISSIONS,
  PERMISSIONS.USER_VIEW,
  PERMISSIONS.USER_MANAGE,
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.SETTINGS_MANAGE,
  PERMISSIONS.CONFIG_MANAGE,
  PERMISSIONS.BILLING_VIEW,
  PERMISSIONS.BILLING_MANAGE,
  PERMISSIONS.NOTIFICATION_VIEW,
  PERMISSIONS.INTEGRATION_VIEW,
  PERMISSIONS.SUBMISSION_HISTORY_VIEW,
];

/** Static role → permission map. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  RECRUITER: RECRUITER_PERMISSIONS,
  RESOURCE_MANAGER: RESOURCE_MANAGER_PERMISSIONS,
  ACCOUNT_MANAGER: ACCOUNT_MANAGER_PERMISSIONS,
  AUDITOR: AUDITOR_PERMISSIONS,
  EMPLOYER: EMPLOYER_PERMISSIONS,
  CANDIDATE: CANDIDATE_PERMISSIONS,
  SUPPORT: SUPPORT_PERMISSIONS,
  ADMIN: ADMIN_PERMISSIONS,
  SUPER_ADMIN: [...ADMIN_PERMISSIONS, PERMISSIONS.ROLE_MANAGE],
};

/**
 * Resolve the effective permission set for a user.
 *
 * The backend may send explicit `permissions` on the token (allowing per-user
 * grants beyond their role); when present those win, otherwise we fall back to
 * the role map.
 */
export function resolvePermissions(
  roles: readonly Role[],
  explicit?: readonly string[],
): ReadonlySet<Permission> {
  if (explicit && explicit.length > 0) {
    return new Set(explicit as Permission[]);
  }
  const set = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      set.add(permission);
    }
  }
  return set;
}

/** Landing route for a role, used after sign-in and for `/` resolution. */
export function homeRouteForRole(role: Role): string {
  switch (role) {
    case ROLES.RECRUITER:
      return "/recruiter/dashboard";
    // Portals below are not built yet; they resolve as their phase lands.
    case ROLES.RESOURCE_MANAGER:
      return "/operations/dashboard";
    case ROLES.ACCOUNT_MANAGER:
      return "/accounts/dashboard";
    case ROLES.AUDITOR:
      return "/admin/audit-logs";
    // Portals below are not built yet; they resolve once their phase lands.
    case ROLES.EMPLOYER:
      return "/employer/dashboard";
    case ROLES.CANDIDATE:
      return "/candidate/dashboard";
    case ROLES.SUPPORT:
      return "/support/dashboard";
    case ROLES.ADMIN:
    case ROLES.SUPER_ADMIN:
      return "/admin/dashboard";
    default:
      return "/recruiter/dashboard";
  }
}
