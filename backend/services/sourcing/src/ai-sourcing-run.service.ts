import { Inject, Injectable } from '@nestjs/common';
import { RequirementService } from '@rap/employer';
import { AI_SERVICE_CLIENT, AiServiceClient } from '@rap/integrations';
import { AppException, AuthenticatedActor, ErrorCode } from '@rap/shared';
import { AiJobService } from './ai-jobs/ai-job.service';
import { TalentPoolService } from './talent-pool/talent-pool.service';

/**
 * Requirement context handed to the AI service.
 *
 * Mirrors the AI service's `RequirementContext`, in camelCase, so it can be
 * forwarded verbatim. The AI service has no database and cannot resolve a bare
 * `requirementId`, so the caller must supply the requirement itself — the same
 * rule `AISourcingService` already applies to agent dispatch:
 * "Dispatch the FULL JD context to agents/ (never just 'Java Developer')."
 */
export interface AiRequirementContext {
  id: string;
  reference: string;
  title: string;
  clientName: string;
  location: string;
  remote: boolean;
  employmentType: string;
  minExperienceYears: number | null;
  skills: string[];
  rateMin: number | null;
  rateMax: number | null;
  currency: string;
  description: string | null;
  workAuthorizationsAllowed: string[];
  taxTermsAllowed: string[];
  openings: number;
}

/**
 * Requirement context sent to the AI service.
 *
 * Shared by a sourcing run and a recruiter's URL import so a candidate found
 * either way is scored against the same requirement. Takes the requirement
 * entity (any object with these fields) and copies only these fields, so
 * `endClientName` never leaves the backend (business rule 10).
 */
export function toAiRequirementContext(requirement: AiRequirementContext): AiRequirementContext {
  return {
    id: requirement.id,
    reference: requirement.reference,
    title: requirement.title,
    clientName: requirement.clientName,
    location: requirement.location,
    remote: requirement.remote,
    employmentType: requirement.employmentType,
    minExperienceYears: requirement.minExperienceYears,
    skills: requirement.skills ?? [],
    rateMin: requirement.rateMin,
    rateMax: requirement.rateMax,
    currency: requirement.currency,
    description: requirement.description,
    workAuthorizationsAllowed: requirement.workAuthorizationsAllowed ?? [],
    taxTermsAllowed: requirement.taxTermsAllowed ?? [],
    openings: requirement.openings,
  };
}

/**
 * Candidates each provider may return per sourcing run. Raised from 25 to widen
 * the shortlist; the agents service accepts up to 200 and every provider still
 * applies its own API page-size cap.
 */
export const AI_SOURCING_MAX_RESULTS_PER_PROVIDER = 50;

export interface StartSourcingOptions {
  /**
   * `all` (default): rank the talent pool first, then search outside sources.
   * `pool`: rank only people RAP already has; no outside search.
   */
  scope?: 'all' | 'pool';
  /** With `pool`: only these people (the talent pool's "Add to requirement"). */
  candidateIds?: string[];
}

export interface StartSourcingResult {
  jobId: string;
  status: string;
  requirementId: string;
  dispatched: boolean;
  note: string | null;
}

/**
 * Starts an AI sourcing run for a requirement (RAP §6/§7).
 *
 * Deliberately asynchronous: a multi-provider search takes far longer than an
 * HTTP request should, so this records an `AiJob`, dispatches it with full
 * context, and returns the job id immediately. The recruiter's UI then tracks
 * the real job rather than a simulated progress bar, and the AI service reports
 * completion back through `POST /ai/jobs/:id/callback`.
 *
 * The end-client identity is **not** forwarded. `getEntity()` returns the
 * unmasked requirement, but `endClientName` is governed by business rule 10 and
 * must not leave the backend for a recruiter-facing sourcing run.
 */
@Injectable()
export class AiSourcingRunService {
  constructor(
    private readonly requirements: RequirementService,
    private readonly jobs: AiJobService,
    @Inject(AI_SERVICE_CLIENT) private readonly ai: AiServiceClient,
    private readonly talentPool: TalentPoolService,
  ) {}

  async start(
    reqIdOrId: string,
    actor?: AuthenticatedActor,
    options: StartSourcingOptions = {},
  ): Promise<StartSourcingResult> {
    // Validates existence and gives us the full requirement to forward. The
    // recruiter UI addresses requirements by public REQ_ID, so accept either
    // form, then key the job and its candidates by the internal id only.
    const requirement = await this.requirements.getEntityByReqId(reqIdOrId);
    const requirementId = requirement.id;

    const context = toAiRequirementContext(requirement);
    const poolOnly = options.scope === 'pool';

    // Rediscovery: people already in RAP are ranked for every new requirement
    // before (or, for `pool`, instead of) any outside search.
    const internalCandidates = await this.talentPool.contextsFor(requirementId, options.candidateIds);
    if (poolOnly && internalCandidates.length === 0) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        options.candidateIds?.length
          ? 'Those candidates are already on this requirement.'
          : 'Your talent pool has no one outside this requirement yet. Run a full search first.',
      );
    }

    const job = await this.jobs.create(
      {
        agent: 'SOURCING',
        entityType: 'Requirement',
        entityId: requirementId,
        // The dispatcher forwards this straight through to the AI service.
        input: {
          requirementId,
          requirement: context,
          maxResultsPerProvider: AI_SOURCING_MAX_RESULTS_PER_PROVIDER,
          internalCandidates,
          ...(poolOnly ? { providers: ['internal'] } : {}),
        },
      },
      actor,
    );

    const dispatched = job.status === 'RUNNING' || job.error === null;

    return {
      jobId: job.id,
      status: job.status,
      requirementId,
      dispatched,
      note: job.error,
    };
  }

  /**
   * Current state of the most recent sourcing job for a requirement.
   *
   * Returns `null` when none has run, so the UI can show an honest "not started
   * yet" rather than inventing a status.
   */
  async latestForRequirement(reqIdOrId: string) {
    const requirement = await this.requirements.getEntityByReqId(reqIdOrId);
    const page = await this.jobs.list({
      page: 1,
      pageSize: 1,
      agent: 'SOURCING',
      entityId: requirement.id,
    });
    return page.items[0] ?? null;
  }
}
