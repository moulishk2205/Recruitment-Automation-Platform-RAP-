/**
 * Centralised route table.
 *
 * Every navigation target is declared here so links, guards, middleware, and
 * the sidebar all agree on paths — and so adding the Employer / Candidate /
 * Admin / Support portals later is an additive change.
 */

export const ROUTES = {
  // Public
  login: "/login",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",

  // Recruiter portal
  recruiter: {
    root: "/recruiter",
    dashboard: "/recruiter/dashboard",
    requirements: "/recruiter/requirements",
    requirementDetail: (id: string) => `/recruiter/requirements/${id}`,
    candidates: "/recruiter/candidates",
    /**
     * A requirement's workspace (Shortlist, Pipeline, Outreach, Details).
     * `reqId` is the public `RQ-YY-NNNNNNN` form so the URL is shareable.
     */
    requirementCandidates: (reqId: string) => `/recruiter/requirements/${reqId}`,
    candidateDetail: (id: string) => `/recruiter/candidates/detail/${id}`,
    pipeline: "/recruiter/pipeline",
    interviews: "/recruiter/interviews",
    submissions: "/recruiter/submissions",
    reports: "/recruiter/reports",
    settings: "/recruiter/settings",
  },

  // Operations portal
  operations: {
    root: "/operations",
    dashboard: "/operations/dashboard",
    reviews: "/operations/reviews",
    sla: "/operations/sla",
    escalations: "/operations/escalations",
    workload: "/operations/workload",
  },

  // Administrator portal
  admin: {
    root: "/admin",
    dashboard: "/admin/dashboard",
    users: "/admin/users",
    userDetail: (id: string) => `/admin/users/${id}`,
    auditLogs: "/admin/audit-logs",
    billing: "/admin/billing",
    masterData: "/admin/master-data",
    requirementDatabase: "/admin/requirement-database",
    settings: "/admin/settings",
  },

  // System
  forbidden: "/403",
  notFound: "/404",
} as const;

/** Paths reachable without a session. */
export const PUBLIC_ROUTES: readonly string[] = [
  ROUTES.login,
  ROUTES.forgotPassword,
  ROUTES.resetPassword,
];

export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}
