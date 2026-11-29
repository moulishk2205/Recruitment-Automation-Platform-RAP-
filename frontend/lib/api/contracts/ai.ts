import { z } from "zod";

/**
 * AI job contracts.
 *
 * These mirror the backend's `AiJob` entity
 * (`services/sourcing/src/ai-jobs/ai-job.entities.ts`) and the sourcing result
 * the AI service writes into `output` via the job callback.
 *
 * Every response is `.parse()`d, so a backend shape change fails loudly at the
 * service boundary instead of rendering as a silently empty screen.
 */

/** Matches the backend `AiJobStatus` union exactly. */
export const aiJobStatusSchema = z.enum([
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
]);
export type AiJobStatus = z.infer<typeof aiJobStatusSchema>;

export const aiAgentSchema = z.enum([
  "REQUIREMENT",
  "SOURCING",
  "RESUME",
  "MATCHING",
  "COMPLIANCE",
  "COMMUNICATION",
  "ANALYTICS",
]);

/**
 * Which providers actually ran.
 *
 * Surfaced in the UI deliberately: "12 candidates" without this implies
 * complete coverage of a search that may only have run against half its
 * sources.
 */
export const sourcingCoverageSchema = z.object({
  note: z.string().nullable().optional(),
  providersSucceeded: z.array(z.string()).default([]),
  providersFailed: z.array(z.string()).default([]),
  isPartial: z.boolean().default(false),
});
export type SourcingCoverage = z.infer<typeof sourcingCoverageSchema>;

export const ingestionReportSchema = z.object({
  received: z.number().default(0),
  rejected: z.number().default(0),
  canonical: z.number().default(0),
  merged: z.number().default(0),
  possibleDuplicates: z.number().default(0),
});

/** One ranked candidate as produced by the AI ranking stage. */
export const rankedCandidateSchema = z.object({
  rank: z.number(),
  fullName: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  totalExperience: z.number().nullable().optional(),
  skills: z.array(z.string()).default([]),
  finalScore: z.number(),
  matchScore: z.number(),
  complianceScore: z.number(),
  recommendation: z.string().nullable().optional(),
  matchedSkills: z.array(z.string()).default([]),
  missingSkills: z.array(z.string()).default([]),
  compliancePassed: z.boolean().nullable().optional(),
});
export type RankedCandidate = z.infer<typeof rankedCandidateSchema>;

/**
 * The sourcing run's result, written to `AiJob.output` by the callback.
 *
 * `.passthrough()` because the AI service may add fields ahead of the frontend
 * consuming them; unknown keys are carried rather than rejected.
 */
export const sourcingOutputSchema = z
  .object({
    requirementId: z.string().nullable().optional(),
    candidateCount: z.number().default(0),
    rankedCandidates: z.array(rankedCandidateSchema).default([]),
    coverage: sourcingCoverageSchema.optional(),
    ingestion: ingestionReportSchema.optional(),
    stagesCompleted: z.array(z.string()).default([]),
    errors: z.array(z.record(z.unknown())).default([]),
    durationSeconds: z.number().optional(),
  })
  .passthrough();
export type SourcingOutput = z.infer<typeof sourcingOutputSchema>;

export const aiJobSchema = z.object({
  id: z.string(),
  agent: aiAgentSchema,
  status: aiJobStatusSchema,
  entityType: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  attempts: z.number().default(0),
  maxAttempts: z.number().default(3),
  output: sourcingOutputSchema.nullable().optional(),
  error: z.string().nullable().optional(),
  queuedAt: z.string(),
  startedAt: z.string().nullable().optional(),
  finishedAt: z.string().nullable().optional(),
  latencyMs: z.number().nullable().optional(),
  correlationId: z.string(),
});
export type AiJob = z.infer<typeof aiJobSchema>;

/** Response from starting a sourcing run. */
export const startSourcingResultSchema = z.object({
  jobId: z.string(),
  status: aiJobStatusSchema,
  requirementId: z.string(),
  dispatched: z.boolean(),
  note: z.string().nullable().optional(),
});
export type StartSourcingResult = z.infer<typeof startSourcingResultSchema>;

/** A job is finished when it can no longer change. */
export function isTerminal(status: AiJobStatus): boolean {
  return status === "SUCCEEDED" || status === "FAILED" || status === "CANCELLED";
}

// ---------------------------------------------------------------------------
// Résumé inbox upload — `POST /sourcing/resume-inbox` (multipart/form-data)
// ---------------------------------------------------------------------------

/**
 * Where a batch of résumé files came from. Decides the inbox subfolder, and
 * with it the source recorded on the candidates parsed from them. RAP never
 * visits Monster or Dice; these are files the recruiter downloaded there.
 */
export const RESUME_INBOX_SOURCES = ["monster", "dice", "email", "other"] as const;
export type ResumeInboxSource = (typeof RESUME_INBOX_SOURCES)[number];

/** Upload limits, mirrored from the agents service so a bad batch fails before it is sent. */
export const RESUME_INBOX_LIMITS = {
  maxFiles: 20,
  maxFileBytes: 10 * 1024 * 1024,
  extensions: [".pdf", ".docx", ".txt", ".md", ".html"],
} as const;

const inboxFileSchema = z.object({
  fileName: z.string(),
  sha256: z.string(),
});

export const resumeInboxUploadResultSchema = z.object({
  /** Written to the inbox; the next sourcing run parses them. */
  saved: z.array(inboxFileSchema).default([]),
  /** Byte-identical to a file already in the inbox, so not written again. */
  duplicates: z.array(inboxFileSchema).default([]),
  rejected: z.array(z.object({ fileName: z.string(), reason: z.string() })).default([]),
});
export type ResumeInboxUploadResult = z.infer<typeof resumeInboxUploadResultSchema>;


// ---------------------------------------------------------------------------
// Recruiter intelligence
// ---------------------------------------------------------------------------

/**
 * A Copilot answer.
 *
 * `referencedCandidateIds` are the candidates the answer actually cites, so the
 * UI can link to real records — and so a reader can verify the answer against
 * the data rather than trusting the prose.
 */
export const copilotAnswerSchema = z.object({
  answer: z.string(),
  intent: z.string(),
  referencedCandidateIds: z.array(z.string()).default([]),
  grounded: z.boolean().default(true),
  meta: z
    .object({
      model: z.string(),
      version: z.string(),
      generatedAt: z.string(),
      correlationId: z.string().nullable().optional(),
    })
    .optional(),
});
export type CopilotAnswer = z.infer<typeof copilotAnswerSchema>;

export const interviewRecommendationSchema = z.enum([
  "PROCEED",
  "PROCEED_WITH_RESERVATIONS",
  "DO_NOT_PROCEED",
  "INSUFFICIENT_DATA",
]);
export type InterviewRecommendation = z.infer<typeof interviewRecommendationSchema>;

export const interviewAnalysisSchema = z.object({
  summary: z.string(),
  strengths: z.array(z.string()).default([]),
  concerns: z.array(z.string()).default([]),
  technicalSummary: z.string().nullable().optional(),
  behaviouralSummary: z.string().nullable().optional(),
  followUpQuestions: z.array(z.string()).default([]),
  recommendation: interviewRecommendationSchema,
  confidence: z.number(),
  averageRating: z.number().nullable().optional(),
  panelSize: z.number().default(0),
  /** Feedback withheld for referencing a protected characteristic. */
  flaggedForReview: z.array(z.string()).default([]),
});
export type InterviewAnalysis = z.infer<typeof interviewAnalysisSchema>;

export const communicationChannelSchema = z.enum(["EMAIL", "SMS"]);
export type CommunicationChannel = z.infer<typeof communicationChannelSchema>;

export const communicationPurposeSchema = z.enum([
  "initial_outreach",
  "follow_up",
  "interview_invitation",
  "status_update",
  "re_engagement",
  "rejection",
]);
export type CommunicationPurpose = z.infer<typeof communicationPurposeSchema>;

/**
 * A generated message draft.
 *
 * `sent` is always false: this endpoint drafts and never delivers. The field is
 * explicit so the UI can state plainly that nothing has reached the candidate.
 */
export const communicationDraftSchema = z.object({
  subject: z.string().nullable().optional(),
  body: z.string(),
  sent: z.boolean().default(false),
});
export type CommunicationDraft = z.infer<typeof communicationDraftSchema>;


/**
 * Sourcing effectiveness, counted from completed AI sourcing runs.
 *
 * `hasData` distinguishes "no sourcing has run" from "sourcing ran and found
 * nothing". Without it a zeroed dashboard reads as a measured result.
 */
export const sourcingEffectivenessSchema = z.object({
  hasData: z.boolean(),
  runs: z.number().default(0),
  succeededRuns: z.number().default(0),
  failedRuns: z.number().default(0),
  partialRuns: z.number().default(0),
  candidatesFound: z.number().default(0),
  duplicatesMerged: z.number().default(0),
  candidatesRejected: z.number().default(0),
  avgCandidatesPerRun: z.number().default(0),
  avgDurationSeconds: z.number().default(0),
  byProvider: z
    .array(
      z.object({
        provider: z.string(),
        succeeded: z.number().default(0),
        failed: z.number().default(0),
      }),
    )
    .default([]),
});
export type SourcingEffectiveness = z.infer<typeof sourcingEffectivenessSchema>;

/**
 * Fields extracted from a pasted job description (`POST /ai/requirements/parse`).
 *
 * Advisory pre-fill for the New requirement form. Every field is optional and
 * null when the JD does not state it; values are as extracted (free-text work
 * mode and employment type, pay band without an hourly/annual unit), so the
 * form maps them conservatively and the recruiter reviews before saving.
 */
export const parsedJobDescriptionSchema = z.object({
  title: z.string().nullish(),
  skills: z.array(z.string()).default([]),
  minExperienceYears: z.number().nullish(),
  maxExperienceYears: z.number().nullish(),
  workAuthorizations: z.array(z.string()).nullish(),
  taxTerms: z.array(z.string()).nullish(),
  location: z.string().nullish(),
  workMode: z.string().nullish(),
  employmentType: z.string().nullish(),
  mandatorySkills: z.array(z.string()).default([]),
  preferredSkills: z.array(z.string()).default([]),
  education: z.array(z.string()).default([]),
  certifications: z.array(z.string()).default([]),
  salaryMin: z.number().nullish(),
  salaryMax: z.number().nullish(),
  currency: z.string().nullish(),
});
export type ParsedJobDescription = z.infer<typeof parsedJobDescriptionSchema>;
