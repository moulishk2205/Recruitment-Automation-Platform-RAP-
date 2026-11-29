import { z } from "zod";

/**
 * Recruiter dashboard contract.
 *
 * Mirrors the DTO the NestJS analytics service will return. Defined ahead of
 * the backend on purpose: the shape is the agreement between the two repos, so
 * screens can be built against it today and connected without edits later.
 */

export const dashboardMetricSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.number(),
  /** Percentage change against the previous period; null when unavailable. */
  changePercent: z.number().nullable(),
  format: z.enum(["number", "percent", "duration_days", "currency"]).default("number"),
});
export type DashboardMetric = z.infer<typeof dashboardMetricSchema>;

/** One stage of the hiring funnel, ordered from sourced to placed. */
export const funnelStageSchema = z.object({
  stage: z.enum(["SOURCED", "SCREENED", "SUBMITTED", "INTERVIEWED", "OFFERED", "PLACED"]),
  count: z.number().int().nonnegative(),
});
export type FunnelStage = z.infer<typeof funnelStageSchema>;

export const pipelineDistributionSchema = z.object({
  status: z.enum(["NEW", "IN_PROGRESS", "SHORTLISTED", "REJECTED"]),
  count: z.number().int().nonnegative(),
});
export type PipelineDistribution = z.infer<typeof pipelineDistributionSchema>;

export const activityEntrySchema = z.object({
  id: z.string(),
  type: z.enum([
    "REQUIREMENT_CREATED",
    "CANDIDATE_SOURCED",
    "RESUME_PARSED",
    "MATCH_COMPLETED",
    "INTERVIEW_SCHEDULED",
    "OFFER_RELEASED",
  ]),
  message: z.string(),
  occurredAt: z.string().datetime(),
  actor: z.string().nullable(),
  /** Set when the entry was produced by an AI agent rather than a person. */
  agent: z.string().nullable(),
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const dashboardSummarySchema = z.object({
  metrics: z.array(dashboardMetricSchema),
  funnel: z.array(funnelStageSchema),
  pipeline: z.array(pipelineDistributionSchema),
  recentActivity: z.array(activityEntrySchema),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
