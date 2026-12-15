import { apiClient } from "@/lib/api/client";
import {
  candidateSchema,
  importUrlsResultSchema,
  interviewSchema,
  pipelineCardSchema,
  requirementSchema,
  submissionSchema,
  type Candidate,
  type CandidateListParams,
  type ImportUrlsResult,
  type Interview,
  type ListParams,
  type PipelineCard,
  type Requirement,
  type RequirementListParams,
  type Submission,
} from "@/lib/api/contracts/recruitment";
import { z } from "zod";
import {
  skillsFromText,
  type CreateCandidateValues,
  type CreateRequirementValues,
  type CreateSubmissionValues,
  type ScheduleInterviewValues,
} from "@/lib/api/contracts/mutations";

/**
 * Domain services for the Recruiter Portal.
 *
 * Each method is a typed passthrough to the backend, validated on the way out.
 * Nothing here simulates a response — while `NEXT_PUBLIC_API_BASE_URL` is
 * unset, `apiClient` raises `ServiceUnavailableError` and the calling screen
 * renders its backend-pending state.
 *
 * Only parameters the backend declares on its query DTOs are sent. NestJS runs
 * with `whitelist: true`, so anything else is stripped server-side and would
 * present as a filter that silently does nothing.
 */

export const requirementsService = {
  /** GET /requirements — filters: status, priority, assignedRecruiterId. */
  async list(params?: RequirementListParams): Promise<Requirement[]> {
    const data = await apiClient.get<unknown>("/requirements", {
      query: {
        status: params?.status,
        priority: params?.priority,
        assignedRecruiterId: params?.assignedRecruiterId,
        page: params?.page,
      },
    });
    return z.array(requirementSchema).parse(data);
  },

  /** GET /requirements/:id */
  async getById(id: string): Promise<Requirement> {
    const data = await apiClient.get<unknown>(`/requirements/${id}`);
    return requirementSchema.parse(data);
  },
};

export const candidatesService = {
  /** GET /candidates — filters: status, workAuthorization, source, skill, minExperienceYears. */
  async list(params?: CandidateListParams): Promise<Candidate[]> {
    const data = await apiClient.get<unknown>("/candidates", {
      query: {
        status: params?.status,
        workAuthorization: params?.workAuthorization,
        source: params?.source,
        skill: params?.skill,
        minExperienceYears: params?.minExperienceYears,
        page: params?.page,
        pageSize: params?.pageSize,
      },
    });
    return z.array(candidateSchema).parse(data);
  },

  /** GET /candidates/:id */
  async getById(id: string): Promise<Candidate> {
    const data = await apiClient.get<unknown>(`/candidates/${id}`);
    return candidateSchema.parse(data);
  },

  /**
   * GET /requirements/:reqId/candidates — a requirement's candidates only.
   *
   * The requirement workspace previously called `list()` and narrowed the
   * result in the browser, which meant every requirement screen downloaded the
   * entire candidate table and then threw most of it away — and any filter the
   * backend applied had to be re-implemented client-side to match.
   *
   * `reqId` accepts the public `RQ-YY-NNNNNNN` reference or the internal id;
   * `RequirementWorkspaceService.resolve()` handles both, so the shareable URL
   * form can be passed straight through.
   *
   * The response body is a bare array — the API's PaginationHeaderInterceptor
   * unwraps its internal envelope and moves the totals to X-Total-Count and
   * friends, so `z.array()` is the correct parse here.
   */
  async listForRequirement(reqId: string, params?: CandidateListParams): Promise<Candidate[]> {
    const data = await apiClient.get<unknown>(
      `/requirements/${encodeURIComponent(reqId)}/candidates`,
      {
        query: {
          search: params?.search,
          status: params?.status,
          workAuthorization: params?.workAuthorization,
          source: params?.source,
          skill: params?.skill,
          minExperienceYears: params?.minExperienceYears,
          sortBy: params?.sortBy,
          sortOrder: params?.sortOrder,
          page: params?.page,
          // A shortlist is read as a whole, best match first; 100 is the
          // backend's page-size ceiling.
          pageSize: params?.pageSize ?? 100,
        },
      },
    );
    return z.array(candidateSchema).parse(data);
  },

  /**
   * PATCH /requirements/:reqId/candidates/:candidateId — move a candidate
   * within a requirement's shortlist (New, In progress, Shortlisted, Rejected).
   *
   * Scoped to the requirement on purpose: the shortlist decision belongs to
   * this requirement, and the backend rejects a candidate that is not on it.
   */
  async updateStatus(
    reqId: string,
    candidateId: string,
    status: Candidate["status"],
  ): Promise<Candidate> {
    const data = await apiClient.patch<unknown>(
      `/requirements/${encodeURIComponent(reqId)}/candidates/${encodeURIComponent(candidateId)}`,
      { status },
    );
    return candidateSchema.parse(data);
  },
};

export const pipelineService = {
  /** GET /pipeline */
  async list(params?: { requirementId?: string }): Promise<PipelineCard[]> {
    const data = await apiClient.get<unknown>("/pipeline", {
      query: { requirementId: params?.requirementId },
    });
    return z.array(pipelineCardSchema).parse(data);
  },
};

export const submissionsService = {
  /** GET /submissions — filters: status, candidateId, requirementId. */
  async list(
    params?: ListParams & { candidateId?: string; requirementId?: string },
  ): Promise<Submission[]> {
    const data = await apiClient.get<unknown>("/submissions", {
      query: {
        status: params?.status,
        candidateId: params?.candidateId,
        requirementId: params?.requirementId,
        page: params?.page,
      },
    });
    return z.array(submissionSchema).parse(data);
  },
};

export const interviewsService = {
  /**
   * GET /interviews — filters: status, candidateId, requirementId.
   *
   * `status` here is the interview *state* enum (SCHEDULED, CONFIRMED, …).
   * The Upcoming/Today/Past tabs are a time scope, which the backend does not
   * model, so that narrowing happens client-side in the view.
   */
  async list(
    params?: ListParams & { candidateId?: string; requirementId?: string },
  ): Promise<Interview[]> {
    const data = await apiClient.get<unknown>("/interviews", {
      query: {
        status: params?.status,
        candidateId: params?.candidateId,
        requirementId: params?.requirementId,
        page: params?.page,
      },
    });
    return z.array(interviewSchema).parse(data);
  },
};

/** Stable cache keys, colocated with the services that own them. */
export const recruitmentKeys = {
  requirements: (params?: RequirementListParams) => ["requirements", params ?? {}] as const,
  requirement: (id: string) => ["requirements", id] as const,
  candidates: (params?: CandidateListParams) => ["candidates", params ?? {}] as const,
  candidate: (id: string) => ["candidates", id] as const,
  requirementCandidates: (reqId: string, params?: CandidateListParams) =>
    ["requirements", reqId, "candidates", params ?? {}] as const,
  pipeline: (params?: { requirementId?: string }) => ["pipeline", params ?? {}] as const,
  submissions: (params?: ListParams) => ["submissions", params ?? {}] as const,
  interviews: (params?: ListParams) => ["interviews", params ?? {}] as const,
};

/* ===========================================================================
 * Write operations
 *
 * Each maps a validated form value object onto the backend DTO. Payload shaping
 * (skills text -> string[], local datetime -> UTC ISO) happens here so views
 * stay declarative and the transformation is testable in one place.
 * =========================================================================== */

export const requirementsMutations = {
  /** POST /requirements */
  async create(values: CreateRequirementValues): Promise<Requirement> {
    const data = await apiClient.post<unknown>("/requirements", {
      title: values.title,
      clientName: values.clientName,
      endClientName: values.endClientName || undefined,
      location: values.location,
      remote: values.remote,
      employmentType: values.employmentType,
      priority: values.priority,
      openings: values.openings,
      minExperienceYears: values.minExperienceYears,
      skills: skillsFromText(values.skillsText),
      rateMin: values.rateMin,
      rateMax: values.rateMax,
      currency: values.currency,
      description: values.description || undefined,
      targetCloseDate: values.targetCloseDate || undefined,
      openImmediately: values.openImmediately,
    });
    return requirementSchema.parse(data);
  },

  /** POST /requirements/:id/sourcing — hands the requirement to the sourcing flow. */
  async startSourcing(id: string): Promise<void> {
    await apiClient.post<void>(`/requirements/${id}/sourcing`);
  },
};

export const candidatesMutations = {
  /** POST /candidates */
  async create(values: CreateCandidateValues): Promise<Candidate> {
    const data = await apiClient.post<unknown>("/candidates", {
      firstName: values.firstName,
      lastName: values.lastName,
      email: values.email,
      phone: values.phone || undefined,
      headline: values.headline || undefined,
      location: values.location || undefined,
      skills: skillsFromText(values.skillsText),
      workAuthorization: values.workAuthorization,
      experienceYears: values.experienceYears,
      noticePeriodDays: values.noticePeriodDays,
      source: values.source,
    });
    return candidateSchema.parse(data);
  },

  /**
   * POST /requirements/:reqId/candidates/import-urls — "Add from URL".
   *
   * Synchronous: the backend waits while the agents service reads each page
   * (robots.txt first, one polite request per page) and then stores whoever it
   * found. Five slow pages can take most of a minute, so this call gets its
   * own timeout instead of the default 30 s.
   */
  async importFromUrls(reqId: string, urls: readonly string[]): Promise<ImportUrlsResult> {
    const data = await apiClient.post<unknown>(
      `/requirements/${encodeURIComponent(reqId)}/candidates/import-urls`,
      { urls },
      { timeoutMs: IMPORT_URLS_TIMEOUT_MS },
    );
    return importUrlsResultSchema.parse(data);
  },
};

/** Ceiling for one "Add from URL" call; see `candidatesMutations.importFromUrls`. */
export const IMPORT_URLS_TIMEOUT_MS = 70_000;

export const interviewsMutations = {
  /** POST /interviews/schedule */
  async schedule(values: ScheduleInterviewValues): Promise<Interview> {
    const data = await apiClient.post<unknown>("/interviews/schedule", {
      candidateId: values.candidateId,
      requirementId: values.requirementId,
      // `datetime-local` has no zone; the browser interprets it as local time
      // and toISOString() converts to the UTC instant the API expects.
      scheduledAt: new Date(values.scheduledAtLocal).toISOString(),
      durationMinutes: values.durationMinutes,
      mode: values.mode,
      interviewers: skillsFromText(values.interviewersText),
      meetingUrl: values.meetingUrl || undefined,
      round: values.round,
    });
    return interviewSchema.parse(data);
  },
};

export const submissionsMutations = {
  /** POST /submissions */
  async create(values: CreateSubmissionValues): Promise<Submission> {
    const data = await apiClient.post<unknown>("/submissions", {
      candidateId: values.candidateId,
      requirementId: values.requirementId,
      submittedRate: values.submittedRate,
      currency: values.currency,
      taxTerm: values.taxTerm,
      primary: values.primary,
    });
    return submissionSchema.parse(data);
  },
};

export const pipelineMutations = {
  /** PATCH /pipeline/:id/stage */
  async transition(id: string, stage: PipelineCard["stage"], note?: string): Promise<void> {
    await apiClient.patch<void>(`/pipeline/${id}/stage`, { stage, note: note || undefined });
  },
};
