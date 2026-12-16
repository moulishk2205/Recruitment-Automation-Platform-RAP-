/**
 * Fine-grained permissions.
 *
 * Values are `<domain>:<action>` strings, matching the vocabulary the frontend
 * RBAC layer already uses (lib/rbac/permissions.ts) so that, if per-user grants
 * are ever embedded in the token, both sides speak the same language. Backend
 * authorization checks use these via the @RequirePermissions() decorator and
 * PermissionsGuard rather than scattering role checks through controllers.
 *
 * Enum KEYS follow the UPPER_SNAKE naming from the RAP spec; VALUES follow the
 * frontend's colon convention.
 */
export enum Permission {
  // Users / administration
  USER_READ = 'user:view',
  USER_MANAGE = 'user:manage',
  ROLE_MANAGE = 'role:manage',
  CONFIG_MANAGE = 'config:manage',
  SETTINGS_MANAGE = 'settings:manage',
  AUDIT_LOG_READ = 'audit:view',

  // Requirements
  REQUIREMENT_READ = 'requirement:view',
  REQUIREMENT_CREATE = 'requirement:create',
  REQUIREMENT_UPDATE = 'requirement:update',
  REQUIREMENT_DELETE = 'requirement:delete',
  REQUIREMENT_CLOSE = 'requirement:close',
  REQUIREMENT_ASSIGN = 'requirement:assign',
  REQUIREMENT_ACCEPT = 'requirement:accept',

  // Candidates
  CANDIDATE_READ = 'candidate:view',
  CANDIDATE_CREATE = 'candidate:create',
  CANDIDATE_UPDATE = 'candidate:update',
  CANDIDATE_CONTACT = 'candidate:contact',
  CANDIDATE_READ_SENSITIVE = 'candidate:read_sensitive',

  // Sourcing / AI
  SOURCING_RUN = 'sourcing:run',
  AI_MATCH_VIEW = 'ai:match:view',
  AI_MATCH_OVERRIDE = 'ai:match:override',

  // Pipeline
  PIPELINE_READ = 'pipeline:view',
  PIPELINE_MOVE = 'pipeline:move',

  // Submissions
  SUBMISSION_READ = 'submission:view',
  SUBMISSION_CREATE = 'submission:create',
  SUBMISSION_REVIEW = 'submission:review',
  SUBMISSION_APPROVE = 'submission:approve',
  SUBMISSION_CLIENT_SUBMIT = 'submission:client_submit',

  // Interviews
  INTERVIEW_READ = 'interview:view',
  INTERVIEW_SCHEDULE = 'interview:schedule',
  INTERVIEW_FEEDBACK = 'interview:feedback',
  INTERVIEW_CANCEL = 'interview:cancel',

  // Offers / placements
  OFFER_READ = 'offer:view',
  OFFER_CREATE = 'offer:create',
  OFFER_APPROVE = 'offer:approve',

  // Documents
  DOCUMENT_READ = 'document:view',
  DOCUMENT_UPLOAD = 'document:upload',
  DOCUMENT_READ_SENSITIVE = 'document:read_sensitive',
  DOCUMENT_VALIDATE = 'document:validate',

  // Compliance
  COMPLIANCE_READ = 'compliance:view',
  COMPLIANCE_OVERRIDE = 'compliance:override',

  // Analytics / reporting
  ANALYTICS_READ = 'analytics:read',
  REPORT_VIEW = 'report:view',
  REPORT_EXPORT = 'report:export',
  COMPLIANCE_REPORT_READ = 'compliance:report:read',
  /** Historical client-submission records (management only: ADMIN, SUPER_ADMIN). */
  SUBMISSION_HISTORY_READ = 'submission_history:view',

  // Billing / subscriptions
  BILLING_READ = 'billing:view',
  BILLING_MANAGE = 'billing:manage',

  // Notifications
  NOTIFICATION_READ = 'notification:view',
  NOTIFICATION_SEND = 'notification:send',

  // Support
  TICKET_READ = 'ticket:view',
  TICKET_MANAGE = 'ticket:manage',

  // Integrations
  INTEGRATION_READ = 'integration:view',

  // Operations — SLA & escalation (gap analysis §5.3)
  SLA_VIEW = 'sla:view',
  SLA_MANAGE = 'sla:manage',
  ESCALATION_VIEW = 'escalation:view',
  ESCALATION_MANAGE = 'escalation:manage',

  // Teams & hierarchy (gap analysis §5.4)
  TEAM_VIEW = 'team:view',
  TEAM_MANAGE = 'team:manage',

  // Accounts / clients (gap analysis §5.5)
  ACCOUNT_VIEW = 'account:view',
  ACCOUNT_MANAGE = 'account:manage',

  // AI orchestration (gap analysis §5.9)
  AI_VIEW = 'ai:view',
  AI_RUN = 'ai:run',
  AI_MANAGE = 'ai:manage',
}

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);
