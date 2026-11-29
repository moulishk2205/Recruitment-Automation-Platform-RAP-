import { apiClient } from "@/lib/api/client";
import {
  aiJobSchema,
  communicationDraftSchema,
  copilotAnswerSchema,
  interviewAnalysisSchema,
  resumeInboxUploadResultSchema,
  sourcingEffectivenessSchema,
  startSourcingResultSchema,
  parsedJobDescriptionSchema,
  type ParsedJobDescription,
  type ResumeInboxSource,
  type ResumeInboxUploadResult,
  type AiJob,
  type CommunicationChannel,
  type CommunicationDraft,
  type CommunicationPurpose,
  type CopilotAnswer,
  type InterviewAnalysis,
  type SourcingEffectiveness,
  type StartSourcingResult,
} from "@/lib/api/contracts/ai";

/**
 * AI sourcing service.
 *
 * Sourcing is asynchronous: `start` returns a job id immediately and the run
 * continues server-side. The UI then polls `latestForRequirement` and shows the
 * job's real state. Nothing here simulates progress — the previous
 * implementation advanced a stepper on a `setTimeout` and then admitted it was
 * not connected.
 */
export const aiKeys = {
  all: ["ai"] as const,
  sourcingJob: (requirementId: string) =>
    [...aiKeys.all, "sourcing", requirementId] as const,
  job: (jobId: string) => [...aiKeys.all, "job", jobId] as const,
  interview: (candidateId: string) =>
    [...aiKeys.all, "interview", candidateId] as const,
  sourcingEffectiveness: () =>
    [...aiKeys.all, "sourcing-effectiveness"] as const,
};

export const aiRequirementService = {
  /**
   * POST /ai/requirements/parse
   *
   * The requirement agent's extraction of a pasted JD. Saves nothing; the New
   * requirement form uses it to pre-fill fields the recruiter then reviews.
   */
  async parseJobDescription(rawText: string): Promise<ParsedJobDescription> {
    const data = await apiClient.post<unknown>("/ai/requirements/parse", { rawText });
    return parsedJobDescriptionSchema.parse(data);
  },
};

export const aiSourcingService = {
  /**
   * POST /sourcing/requirements/:id/start
   *
   * Creates an AiJob and dispatches it with the full requirement context.
   * Returns as soon as the job is recorded — it does not wait for the run.
   */
  async start(
    requirementId: string,
    options?: { scope?: "all" | "pool"; candidateIds?: readonly string[] },
  ): Promise<StartSourcingResult> {
    // scope "pool" ranks only people already in RAP (the talent pool); the
    // default also ranks the pool first, then searches outside sources.
    const data = await apiClient.post<unknown>(
      `/sourcing/requirements/${requirementId}/start`,
      options ?? {},
    );
    return startSourcingResultSchema.parse(data);
  },

  /**
   * GET /sourcing/requirements/:id/status
   *
   * The latest sourcing job for a requirement, or `null` when none has run.
   * Null is a real answer — the UI shows "not started" rather than inventing a
   * status.
   */
  async latestForRequirement(requirementId: string): Promise<AiJob | null> {
    const data = await apiClient.get<unknown>(
      `/sourcing/requirements/${requirementId}/status`,
    );
    if (data === null || data === undefined) return null;
    return aiJobSchema.parse(data);
  },

  /** GET /ai/jobs/:id — a specific job. */
  async getJob(jobId: string): Promise<AiJob> {
    const data = await apiClient.get<unknown>(`/ai/jobs/${jobId}`);
    return aiJobSchema.parse(data);
  },
};

/** Ceiling for one résumé upload: up to 20 files of 10 MB each. */
export const RESUME_INBOX_UPLOAD_TIMEOUT_MS = 120_000;

/**
 * Résumé inbox.
 *
 * Files land in the inbox folder the sourcing run already reads, so uploading
 * creates no candidates by itself: the next AI sourcing run parses the files
 * and ranks them against its requirement.
 */
export const resumeInboxService = {
  /** POST /sourcing/resume-inbox — multipart: `source` plus one `files` part per file. */
  async upload(
    source: ResumeInboxSource,
    files: readonly File[],
  ): Promise<ResumeInboxUploadResult> {
    const body = new FormData();
    body.append("source", source);
    for (const file of files) body.append("files", file, file.name);

    const data = await apiClient.post<unknown>("/sourcing/resume-inbox", body, {
      timeoutMs: RESUME_INBOX_UPLOAD_TIMEOUT_MS,
    });
    return resumeInboxUploadResultSchema.parse(data);
  },
};


/**
 * Recruiter Copilot.
 *
 * Answers are grounded in whatever the backend loads for the given requirement.
 * The Copilot has no memory between calls and no database, so it can only cite
 * candidates the backend supplied — which is what stops it inventing one.
 */
export const copilotService = {
  /** POST /ai/copilot */
  async ask(input: {
    question: string;
    requirementId?: string;
    candidateId?: string;
  }): Promise<CopilotAnswer> {
    const data = await apiClient.post<unknown>("/ai/copilot", input);
    return copilotAnswerSchema.parse(data);
  },
};

/**
 * Interview intelligence.
 *
 * Advisory only. With no feedback recorded the backend answers
 * `INSUFFICIENT_DATA` rather than inventing a panel verdict.
 */
export const interviewIntelligenceService = {
  /** POST /ai/interview/analyze */
  async analyze(input: {
    candidateId: string;
    requirementId?: string;
    feedback?: Array<{
      interviewer?: string;
      roundName?: string;
      rating?: number;
      technicalRating?: number;
      communicationRating?: number;
      comments?: string;
      recommendation?: string;
    }>;
  }): Promise<InterviewAnalysis> {
    const data = await apiClient.post<unknown>("/ai/interview/analyze", {
      ...input,
      feedback: input.feedback ?? [],
    });
    return interviewAnalysisSchema.parse(data);
  },
};

/**
 * Candidate communication.
 *
 * Drafting only — there is deliberately no `send` here. Delivery is a separate,
 * explicit action owned by the backend's notification service, and first
 * outreach requires a human to approve it.
 */
export const communicationService = {
  /** POST /ai/communication/draft */
  async draft(input: {
    candidateId: string;
    requirementId?: string;
    channel: CommunicationChannel;
    purpose: CommunicationPurpose;
  }): Promise<CommunicationDraft> {
    const data = await apiClient.post<unknown>("/ai/communication/draft", input);
    return communicationDraftSchema.parse(data);
  },
};


/**
 * Sourcing analytics.
 *
 * Counted from real completed runs. When nothing has run the response reports
 * `hasData: false` and the UI shows an empty state rather than zeroes.
 */
export const sourcingAnalyticsService = {
  /** GET /analytics/sourcing-effectiveness */
  async effectiveness(): Promise<SourcingEffectiveness> {
    const data = await apiClient.get<unknown>("/analytics/sourcing-effectiveness");
    return sourcingEffectivenessSchema.parse(data);
  },
};
