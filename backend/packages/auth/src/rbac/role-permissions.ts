import { ALL_PERMISSIONS, Permission, Role } from '@rap/shared';

const P = Permission;

const RECRUITER: readonly Permission[] = [
  P.REQUIREMENT_READ,
  P.REQUIREMENT_CREATE,
  P.REQUIREMENT_UPDATE,
  P.REQUIREMENT_CLOSE,
  P.REQUIREMENT_ACCEPT,
  P.CANDIDATE_READ,
  P.CANDIDATE_CREATE,
  P.CANDIDATE_UPDATE,
  P.CANDIDATE_CONTACT,
  P.SOURCING_RUN,
  P.AI_MATCH_VIEW,
  P.AI_MATCH_OVERRIDE,
  P.PIPELINE_READ,
  P.PIPELINE_MOVE,
  P.SUBMISSION_READ,
  P.SUBMISSION_CREATE,
  P.INTERVIEW_READ,
  P.INTERVIEW_SCHEDULE,
  P.INTERVIEW_FEEDBACK,
  P.INTERVIEW_CANCEL,
  P.OFFER_READ,
  P.OFFER_CREATE,
  P.DOCUMENT_READ,
  P.DOCUMENT_UPLOAD,
  P.COMPLIANCE_READ,
  P.REPORT_VIEW,
  P.REPORT_EXPORT,
  P.NOTIFICATION_READ,
  P.AI_VIEW,
  P.AI_RUN,
];

const RESOURCE_MANAGER: readonly Permission[] = [
  ...RECRUITER,
  P.REQUIREMENT_ASSIGN,
  P.SUBMISSION_REVIEW,
  P.SUBMISSION_APPROVE,
  P.CANDIDATE_READ_SENSITIVE,
  P.DOCUMENT_READ_SENSITIVE,
  P.DOCUMENT_VALIDATE,
  P.COMPLIANCE_OVERRIDE,
  P.ANALYTICS_READ,
  // Operations portal (§5.3)
  P.SLA_VIEW,
  P.SLA_MANAGE,
  P.ESCALATION_VIEW,
  P.ESCALATION_MANAGE,
  P.TEAM_VIEW,
];

// Recruiting Manager (§5.4): team oversight + approvals + metrics.
const RECRUITING_MANAGER: readonly Permission[] = [
  ...RECRUITER,
  P.REQUIREMENT_ASSIGN,
  P.SUBMISSION_REVIEW,
  P.SUBMISSION_APPROVE,
  P.TEAM_VIEW,
  P.TEAM_MANAGE,
  P.ANALYTICS_READ,
];

const ACCOUNT_MANAGER: readonly Permission[] = [
  P.REQUIREMENT_READ,
  P.REQUIREMENT_CREATE,
  P.REQUIREMENT_UPDATE,
  P.REQUIREMENT_CLOSE,
  P.REQUIREMENT_ASSIGN,
  P.CANDIDATE_READ,
  P.SUBMISSION_READ,
  P.SUBMISSION_CLIENT_SUBMIT,
  P.INTERVIEW_READ,
  P.INTERVIEW_SCHEDULE,
  P.OFFER_READ,
  P.OFFER_APPROVE,
  P.ANALYTICS_READ,
  P.REPORT_VIEW,
  P.REPORT_EXPORT,
  P.NOTIFICATION_READ,
  // Account portal (§5.5)
  P.ACCOUNT_VIEW,
  P.ACCOUNT_MANAGE,
  P.BILLING_READ,
  P.AI_VIEW,
];

const EMPLOYER: readonly Permission[] = [
  P.REQUIREMENT_READ,
  P.REQUIREMENT_CREATE,
  P.CANDIDATE_READ,
  P.SUBMISSION_READ,
  P.INTERVIEW_READ,
  P.INTERVIEW_SCHEDULE,
  P.OFFER_READ,
  P.OFFER_APPROVE,
  P.REPORT_VIEW,
  P.BILLING_READ,
  P.NOTIFICATION_READ,
];

const CANDIDATE: readonly Permission[] = [
  P.INTERVIEW_READ,
  P.OFFER_READ,
  P.DOCUMENT_READ,
  P.DOCUMENT_UPLOAD,
  P.NOTIFICATION_READ,
];

const SUPPORT: readonly Permission[] = [
  P.TICKET_READ,
  P.TICKET_MANAGE,
  P.USER_READ,
  P.REQUIREMENT_READ,
  P.CANDIDATE_READ,
  P.SUBMISSION_READ,
  P.NOTIFICATION_READ,
];

const AUDITOR: readonly Permission[] = [
  P.AUDIT_LOG_READ,
  P.ANALYTICS_READ,
  P.REPORT_VIEW,
  P.COMPLIANCE_READ,
  P.COMPLIANCE_REPORT_READ,
  P.REQUIREMENT_READ,
  P.CANDIDATE_READ,
  P.SUBMISSION_READ,
  P.PIPELINE_READ,
  P.INTERVIEW_READ,
  P.DOCUMENT_READ,
  P.SLA_VIEW,
  P.ESCALATION_VIEW,
  P.ACCOUNT_VIEW,
  P.AI_VIEW,
];

const ADMIN: readonly Permission[] = Array.from(
  new Set<Permission>([
    ...RECRUITER,
    ...RESOURCE_MANAGER,
    ...RECRUITING_MANAGER,
    ...ACCOUNT_MANAGER,
    ...SUPPORT,
    P.USER_READ,
    P.USER_MANAGE,
    P.AUDIT_LOG_READ,
    P.SETTINGS_MANAGE,
    P.CONFIG_MANAGE,
    P.ANALYTICS_READ,
    P.INTEGRATION_READ,
    P.NOTIFICATION_SEND,
    P.COMPLIANCE_REPORT_READ,
    P.BILLING_READ,
    // Management reporting over imported submission history. Deliberately
    // not granted to recruiters, managers or auditors.
    P.SUBMISSION_HISTORY_READ,
    P.BILLING_MANAGE,
    // Full operations / teams / accounts / AI management
    P.SLA_MANAGE,
    P.ESCALATION_MANAGE,
    P.TEAM_MANAGE,
    P.ACCOUNT_MANAGE,
    P.AI_RUN,
    P.AI_MANAGE,
  ]),
);

/** Static role → permission map. SUPER_ADMIN holds every permission. */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  [Role.RECRUITER]: RECRUITER,
  [Role.RESOURCE_MANAGER]: RESOURCE_MANAGER,
  [Role.RECRUITING_MANAGER]: RECRUITING_MANAGER,
  [Role.ACCOUNT_MANAGER]: ACCOUNT_MANAGER,
  [Role.EMPLOYER]: EMPLOYER,
  [Role.CANDIDATE]: CANDIDATE,
  [Role.SUPPORT]: SUPPORT,
  [Role.AUDITOR]: AUDITOR,
  [Role.ADMIN]: ADMIN,
  [Role.SUPER_ADMIN]: [...ALL_PERMISSIONS],
};

/**
 * Resolve a user's effective permissions.
 * Explicit per-user grants (if provided) win over the role map, mirroring the
 * frontend's resolvePermissions() contract.
 */
export function resolvePermissions(
  roles: readonly Role[],
  explicit?: readonly Permission[],
): Permission[] {
  if (explicit && explicit.length > 0) {
    return Array.from(new Set(explicit));
  }
  const set = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      set.add(permission);
    }
  }
  return Array.from(set);
}

/** Landing route for a role — mirrors the frontend's homeRouteForRole(). */
export function homeRouteForRole(role: Role): string {
  switch (role) {
    case Role.RECRUITER:
      return '/recruiter/dashboard';
    case Role.EMPLOYER:
      return '/employer/dashboard';
    case Role.CANDIDATE:
      return '/candidate/dashboard';
    case Role.SUPPORT:
      return '/support/dashboard';
    case Role.ADMIN:
    case Role.SUPER_ADMIN:
      return '/admin/dashboard';
    default:
      return '/recruiter/dashboard';
  }
}
