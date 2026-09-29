import { apiClient } from "@/lib/api/client";
import {
  aiJobSchema,
  communicationDraftSchema,
  copilotAnswerSchema,
  interviewAnalysisSchema,
  sourcingEffectivenessSchema,
  startSourcingResultSchema,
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

export const aiSourcingService = {
  /**
   * POST /sourcing/requirements/:id/start
   *
   * Creates an AiJob and dispatches it with the full requirement context.
   * Returns as soon as the job is recorded — it does not wait for the run.
   */
  async start(requirementId: string): Promise<StartSourcingResult> {
    const data = await apiClient.post<unknown>(
      `/sourcing/requirements/${requirementId}/start`,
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
