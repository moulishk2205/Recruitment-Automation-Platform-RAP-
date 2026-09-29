import { z } from "zod";

/**
 * Operations Portal contracts.
 *
 * Mirrors `services/admin/src/operations/**` and `services/admin/src/teams/**`.
 * Verified field-for-field against live responses on 2026-07-29.
 */

export const severitySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type Severity = z.infer<typeof severitySchema>;

/** `GET /operations/sla-policies` */
export const slaPolicySchema = z.object({
  id: z.string(),
  name: z.string(),
  entityType: z.enum(["REQUIREMENT", "SUBMISSION", "INTERVIEW", "TICKET"]),
  fromStatus: z.string(),
  toStatus: z.string(),
  targetHours: z.number(),
  warnAtPercent: z.number(),
  severity: severitySchema,
  active: z.boolean(),
  createdAt: z.string().datetime(),
});
export type SlaPolicy = z.infer<typeof slaPolicySchema>;

/** `GET /operations/sla-breaches` */
export const slaBreachSchema = z.object({
  id: z.string(),
  policyId: z.string(),
  policyName: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  entityLabel: z.string(),
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  dueAt: z.string().datetime(),
  breachedAt: z.string().datetime().nullable(),
  status: z.enum(["ON_TRACK", "AT_RISK", "BREACHED", "RESOLVED"]),
  elapsedHours: z.number(),
  targetHours: z.number(),
});
export type SlaBreach = z.infer<typeof slaBreachSchema>;

/** `GET /operations/workload` — server-computed, not derived client-side. */
export const recruiterWorkloadSchema = z.object({
  recruiterId: z.string(),
  recruiterName: z.string(),
  activeRequirements: z.number(),
  activeCandidates: z.number(),
  pendingSubmissions: z.number(),
  upcomingInterviews: z.number(),
  capacity: z.number().nullable(),
  utilizationPercent: z.number().nullable(),
  slaAtRisk: z.number(),
  slaBreached: z.number(),
});
export type RecruiterWorkload = z.infer<typeof recruiterWorkloadSchema>;

/** `GET /operations/escalations` */
export const escalationSchema = z.object({
  id: z.string(),
  reason: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  raisedBy: z.string(),
  raisedAt: z.string().datetime(),
  assignedTo: z.string().nullable(),
  severity: severitySchema,
  status: z.enum(["OPEN", "ACKNOWLEDGED", "RESOLVED"]),
  resolvedAt: z.string().datetime().nullable(),
  resolution: z.string().nullable(),
});
export type Escalation = z.infer<typeof escalationSchema>;

/** `GET /teams` */
export const teamSchema = z.object({
  id: z.string(),
  name: z.string(),
  managerId: z.string(),
  managerName: z.string(),
  memberCount: z.number(),
  createdAt: z.string().datetime(),
});
export type Team = z.infer<typeof teamSchema>;

/** `POST /operations/escalations/:id/resolve` */
export const resolveEscalationSchema = z.object({
  resolution: z.string().min(3, "Describe how this was resolved"),
});
export type ResolveEscalationValues = z.infer<typeof resolveEscalationSchema>;

export interface SlaBreachListParams {
  status?: string;
  severity?: string;
}
