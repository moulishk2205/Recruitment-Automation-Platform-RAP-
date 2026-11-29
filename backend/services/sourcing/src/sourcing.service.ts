import { Inject, Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { AI_SERVICE_CLIENT, AiServiceClient, IntegrationError } from '@rap/integrations';
import { AuthenticatedActor, generateId } from '@rap/shared';
import {
  SOURCING_REPOSITORY,
  SourcingRepository,
  SourcingRequest,
} from './domain/sourcing-request.entity';

/**
 * Sourcing application service (RAP §5F). Creates sourcing requests, generates
 * Boolean searches, and triggers AI matching via the typed AiServiceClient.
 * Never contains scraping/browser-automation. When the AI service is
 * unconfigured, Boolean search falls back to a deterministic query and matching
 * reports the unconfigured state honestly.
 */
@Injectable()
export class SourcingService {
  constructor(
    @Inject(SOURCING_REPOSITORY) private readonly repo: SourcingRepository,
    private readonly requirements: RequirementService,
    private readonly candidates: CandidateService,
    @Inject(AI_SERVICE_CLIENT) private readonly ai: AiServiceClient,
  ) {}

  async createRequest(
    requirementId: string,
    input: { sources?: string[]; note?: string },
    actor?: AuthenticatedActor,
  ): Promise<SourcingRequest> {
    await this.requirements.getEntity(requirementId); // validate existence
    const now = new Date().toISOString();
    return this.repo.create({
      id: generateId(),
      requirementId,
      // Internal DB first (business rule 1), then external portals.
      sources: input.sources ?? ['INTERNAL', 'DICE', 'MONSTER'],
      booleanQuery: null,
      note: input.note ?? null,
      status: 'REQUESTED',
      aiJobRef: null,
      requestedById: actor?.id ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  listByRequirement(requirementId: string): Promise<SourcingRequest[]> {
    return this.repo.listByRequirement(requirementId);
  }

  /** Boolean search: AI-generated when configured, deterministic fallback otherwise. */
  async generateBooleanSearch(requirementId: string): Promise<{ query: string; source: 'ai' | 'fallback' }> {
    if (this.ai.configured) {
      try {
        /*
         * Send the requirement itself, not just its id. The AI service holds no
         * database and cannot resolve an id; passing one alone always returned
         * CONTEXT_REQUIRED and silently fell through to the weaker
         * deterministic query below.
         */
        const requirement = await this.requirements.getEntity(requirementId);
        const result = await this.ai.generateBooleanSearch({
          requirementId,
          requirement: toAiRequirementContext(requirement),
        });
        return { query: result.query, source: 'ai' };
      } catch (error) {
        if (!(error instanceof IntegrationError)) throw error;
        // fall through to deterministic
      }
    }
    const requirement = await this.requirements.getEntity(requirementId);
    const skills = requirement.skills;
    const query =
      skills.length > 0
        ? `("${skills.join('" OR "')}")` + (requirement.minExperienceYears ? ` AND experience>=${requirement.minExperienceYears}` : '')
        : requirement.title;
    return { query, source: 'fallback' };
  }

  /** Trigger AI candidate↔requirement matching (recommendations only). */
  async requestMatch(
    requirementId: string,
    candidateIds: string[],
  ): Promise<{ configured: boolean; matches: Array<{ candidateId: string; score: number }> }> {
    if (!this.ai.configured) {
      return { configured: false, matches: [] };
    }

    // Same reason as above: the AI service scores the candidates it is given.
    // Sending ids alone cannot produce a score, only a CONTEXT_REQUIRED error.
    const requirement = await this.requirements.getEntity(requirementId);
    const loaded = await Promise.all(
      candidateIds.map((id) => this.candidates.getEntity(id).catch(() => null)),
    );

    const result = await this.ai.matchCandidates({
      requirementId,
      candidateIds,
      requirement: toAiRequirementContext(requirement),
      candidates: loaded
        .filter((c): c is NonNullable<typeof c> => c !== null)
        .map(toAiCandidateContext),
    });
    return {
      configured: true,
      matches: result.matches.map((m) => ({ candidateId: m.candidateId, score: m.score })),
    };
  }
}


/**
 * Project a Requirement onto the AI service's `RequirementContext`.
 *
 * `endClientName` is deliberately omitted: it is masked by business rule 10 and
 * has no bearing on sourcing or scoring, so it must not leave the backend.
 */
function toAiRequirementContext(requirement: {
  id: string;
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
}) {
  return {
    id: requirement.id,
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
  };
}

/** Project a Candidate onto the AI service's `CandidateContext`. */
function toAiCandidateContext(candidate: object) {
  const row = candidate as Record<string, unknown>;
  const get = <T>(key: string): T | undefined => row[key] as T | undefined;
  return {
    id: get<string>('id'),
    fullName:
      get<string>('fullName') ??
      ([get<string>('firstName'), get<string>('lastName')]
        .filter(Boolean)
        .join(' ') || undefined),
    email: get<string>('email'),
    phone: get<string>('phone'),
    location: get<string>('location'),
    headline: get<string>('headline'),
    totalExperienceYears: get<number>('totalExperienceYears') ?? get<number>('experienceYears'),
    currentCompany: get<string>('currentCompany'),
    currentDesignation: get<string>('currentTitle') ?? get<string>('currentDesignation'),
    noticePeriod: get<string>('noticePeriod'),
    skills: get<string[]>('skills') ?? [],
    education: get<string[]>('education') ?? [],
    certifications: get<string[]>('certifications') ?? [],
  };
}
