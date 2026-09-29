import { z } from "zod";

/**
 * Core recruitment entities.
 *
 * These mirror the DTOs the NestJS domain services will expose. Screens are
 * built against these types today; connecting the endpoints later changes the
 * service bodies only.
 */

export const employmentTypeSchema = z.enum(["W2", "C2C", "TEMP_1099", "FULL_TIME", "CONTRACT"]);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;

export const prioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type Priority = z.infer<typeof prioritySchema>;

/**
 * Mirrors the backend `RequirementStatus` enum exactly
 * (`packages/shared/src/enums/state.enums.ts`).
 *
 * Kept in lockstep deliberately: a requirement moved to ASSIGNED or ACCEPTED by
 * the assign/accept endpoints would fail to parse if this list drifted, and the
 * filter dropdown would send values the backend rejects with a 400.
 */
export const requirementStatusSchema = z.enum([
  "DRAFT",
  "OPEN",
  "ASSIGNED",
  "ACCEPTED",
  "SOURCING",
  "SHORTLISTED",
  "ON_HOLD",
  "CLOSED",
  "CANCELLED",
]);
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;

export const requirementSchema = z.object({
  id: z.string(),
  reference: z.string(),
  title: z.string(),
  clientName: z.string(),
  location: z.string(),
  remote: z.boolean(),
  employmentType: employmentTypeSchema,
  status: requirementStatusSchema,
  priority: prioritySchema,
  openings: z.number().int().positive(),
  submittedCount: z.number().int().nonnegative(),
  minExperienceYears: z.number().nonnegative().nullable(),
  skills: z.array(z.string()),
  rateMin: z.number().nullable(),
  rateMax: z.number().nullable(),
  currency: z.string().default("USD"),
  createdAt: z.string().datetime(),
  targetCloseDate: z.string().datetime().nullable(),
  ownerName: z.string().nullable(),
  /** Real requirement state machine; `status` is the simplified label. */
  domainStatus: z.string().optional(),
  /** Empty string means unassigned — Operations assigns via POST /requirements/:id/assign. */
  assignedRecruiterId: z.string().nullable().optional(),
});
export type Requirement = z.infer<typeof requirementSchema>;

export const workAuthorizationSchema = z.enum([
  "CITIZEN",
  "PERMANENT_RESIDENT",
  "H1B",
  "H4_EAD",
  "OPT",
  "CPT",
  "TN",
  "OTHER",
]);
export type WorkAuthorization = z.infer<typeof workAuthorizationSchema>;

export const candidateSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().email(),
  phone: z.string().nullable(),
  headline: z.string().nullable(),
  location: z.string().nullable(),
  avatarUrl: z.string().url().nullable(),
  status: z.enum(["NEW", "IN_PROGRESS", "SHORTLISTED", "REJECTED"]),
  /** 0–100 confidence from the AI matching engine. */
  matchScore: z.number().min(0).max(100).nullable(),
  experienceYears: z.number().nonnegative().nullable(),
  skills: z.array(z.string()),
  workAuthorization: workAuthorizationSchema.nullable(),
  noticePeriodDays: z.number().int().nonnegative().nullable(),
  source: z.enum(["LINKEDIN", "DICE", "MONSTER", "INTERNAL", "REFERRAL", "DIRECT"]).nullable(),
  updatedAt: z.string().datetime(),
});
export type Candidate = z.infer<typeof candidateSchema>;

export const pipelineStageSchema = z.enum([
  "SOURCED",
  "SCREENING",
  "SUBMITTED",
  "INTERVIEW",
  "OFFER",
  "PLACED",
]);
export type PipelineStage = z.infer<typeof pipelineStageSchema>;

export const pipelineCardSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  stage: pipelineStageSchema,
  matchScore: z.number().min(0).max(100).nullable(),
  updatedAt: z.string().datetime(),
});
export type PipelineCard = z.infer<typeof pipelineCardSchema>;

export const submissionSchema = z.object({
  id: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  clientName: z.string(),
  status: z.enum(["SUBMITTED", "CLIENT_REVIEW", "INTERVIEW", "REJECTED", "OFFERED", "PLACED"]),
  submittedRate: z.number().nullable(),
  currency: z.string().default("USD"),
  submittedAt: z.string().datetime(),
  submittedBy: z.string().nullable(),
  /**
   * The real workflow state machine (`SubmissionStatus`). `status` above is the
   * simplified recruiter-facing label. Operations keys off THIS field —
   * the review queue is `domainStatus === "PENDING_RM_APPROVAL"`.
   */
  domainStatus: z.string().optional(),
  reference: z.string().optional(),
  candidateId: z.string().optional(),
  requirementId: z.string().optional(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const interviewSchema = z.object({
  id: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  clientName: z.string(),
  round: z.number().int().positive(),
  mode: z.enum(["PHONE", "VIDEO", "ONSITE"]),
  status: z.enum(["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
  scheduledAt: z.string().datetime(),
  durationMinutes: z.number().int().positive(),
  interviewers: z.array(z.string()),
  meetingUrl: z.string().url().nullable(),
});
export type Interview = z.infer<typeof interviewSchema>;

/** Standard list envelope used by every paginated collection endpoint. */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  });
}

/**
 * Query parameters accepted by the list endpoints.
 *
 * Only fields the backend actually declares on its DTOs are sent; anything else
 * is silently stripped by NestJS (`whitelist: true`), which would look like a
 * filter that does nothing. `search` is deliberately absent — no list endpoint
 * implements it yet, so it is applied client-side. See docs/10-backend-integration.md.
 */
export interface ListParams {
  status?: string;
  page?: number;
  pageSize?: number;
}

/** `GET /requirements` — status, priority, assignedRecruiterId. */
export interface RequirementListParams extends ListParams {
  priority?: string;
  assignedRecruiterId?: string;
}

/**
 * `GET /candidates` and `GET /requirements/:reqId/candidates`.
 *
 * Both endpoints take the same DTO (`ListCandidatesQueryDto`, which extends
 * `PaginationQueryDto`), verified against the backend source. `search`,
 * `sortBy` and `sortOrder` are inherited from the pagination DTO and are
 * honoured by `CandidateService.listForRequirement` — an earlier comment here
 * claimed no endpoint implemented search, which was true of an older backend
 * and is no longer.
 */
export interface CandidateListParams extends ListParams {
  workAuthorization?: string;
  source?: string;
  skill?: string;
  minExperienceYears?: number;
  /** Free-text, matched server-side. */
  search?: string;
  sortBy?: string;
  sortOrder?: "ASC" | "DESC";
}
