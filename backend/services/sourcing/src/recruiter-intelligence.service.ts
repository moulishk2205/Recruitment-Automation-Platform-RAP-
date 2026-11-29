import { Inject, Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import {
  AI_SERVICE_CLIENT,
  AiServiceClient,
  AnalyzeInterviewResult,
  CopilotCandidate,
  CopilotQueryResult,
  GenerateCommunicationDraftResult,
  InterviewFeedbackInput,
  IntegrationError,
  ParseRequirementResult,
} from '@rap/integrations';

/**
 * Recruiter-facing AI intelligence (RAP §19, §21, §20, §25).
 *
 * The backend assembles context and calls the AI service; the AI service holds
 * no database and reasons only over what it is given. That division is what
 * keeps the Copilot grounded — it cannot mention a candidate the backend did
 * not load, because it has no way to know one exists.
 *
 * Every method here fails loudly rather than degrading into invention: if the
 * AI service is unreachable the caller gets an error, never a plausible answer
 * assembled locally.
 */
@Injectable()
export class RecruiterIntelligenceService {
  constructor(
    private readonly requirements: RequirementService,
    private readonly candidates: CandidateService,
    @Inject(AI_SERVICE_CLIENT) private readonly ai: AiServiceClient,
  ) {}

  get configured(): boolean {
    return this.ai.configured;
  }

  /**
   * Extract structured fields from a pasted job description so the recruiter's
   * requirement form can pre-fill itself. Advisory: nothing is saved here, and
   * the recruiter reviews every field before creating the requirement.
   */
  async parseJobDescription(rawText: string): Promise<ParseRequirementResult> {
    return this.ai.parseRequirement({ rawText });
  }

  /**
   * Answer a recruiter question about a requirement's candidates.
   *
   * Loads the requirement and its candidates and hands both to the AI service.
   * Scoping the pool to the requirement is deliberate: it keeps the answer
   * relevant and stops one requirement's candidates leaking into another's
   * conversation.
   */
  async copilot(
    question: string,
    requirementId?: string,
    candidateId?: string,
  ): Promise<CopilotQueryResult> {
    const context = await this.buildCopilotContext(requirementId);

    /*
     * A candidate-scoped question is framed here rather than by filtering the
     * pool: the Copilot needs every candidate to answer "why is this one #1?".
     */
    const framed =
      candidateId && !question.toLowerCase().includes('candidate')
        ? `${question} (about candidate ${candidateId})`
        : question;

    return this.ai.copilotQuery({ question: framed, context });
  }

  /**
   * Interview intelligence for a candidate.
   *
   * `feedback` may be empty — a recruiter preparing for a first interview has
   * none yet. The AI service answers `INSUFFICIENT_DATA` in that case rather
   * than inventing a panel verdict.
   */
  async interview(
    candidateId: string,
    requirementId: string | undefined,
    feedback: InterviewFeedbackInput[],
  ): Promise<AnalyzeInterviewResult> {
    // Validates existence; a request for an unknown candidate must 404 rather
    // than silently analysing nothing.
    await this.candidates.getEntity(candidateId);

    return this.ai.analyzeInterview({
      candidateId,
      requirementId,
      feedback: feedback ?? [],
    });
  }

  /**
   * Draft candidate communication.
   *
   * Returns a **draft only**. Sending is owned by `packages/notifications` and
   * requires a human to approve first outreach, so nothing here can dispatch a
   * message.
   */
  async communicationDraft(
    candidateId: string,
    requirementId: string | undefined,
    channel: 'EMAIL' | 'SMS',
    purpose: string,
    recruiterName?: string,
  ): Promise<GenerateCommunicationDraftResult> {
    const candidate = await this.candidates.getEntity(candidateId);

    const requirement = requirementId
      ? await this.requirements.getEntity(requirementId).catch(() => null)
      : null;

    return this.ai.generateCommunicationDraft({
      channel,
      context: {
        purpose,
        candidateName: [candidate.firstName, candidate.lastName]
          .filter(Boolean)
          .join(' '),
        jobTitle: requirement?.title,
        // The immediate client only. `endClientName` is masked by business
        // rule 10 and must never reach candidate-facing copy.
        company: requirement?.clientName,
        location: requirement?.location ?? candidate.location,
        recruiterName,
      },
    });
  }

  // ------------------------------------------------------------------

  private async buildCopilotContext(requirementId?: string) {
    if (!requirementId) {
      // Without a requirement there is no candidate pool to reason over. An
      // empty context makes the Copilot say so, which is the correct answer.
      return { candidates: [] as CopilotCandidate[] };
    }

    const requirement = await this.requirements.getEntity(requirementId);

    // Pool capped at 100: enough for a recruiter's working set, and it bounds
    // the payload handed to the AI service.
    const page = await this.candidates.listForRequirement(requirementId, {
      page: 1,
      pageSize: 100,
      sortOrder: 'desc',
      skip: 0,
      take: 100,
    } as never);

    const rows = (page.items ?? []) as unknown as Array<Record<string, unknown>>;

    // Rank by match score so "#1" in an answer matches what the recruiter sees
    // in the ranked table. Unscored candidates sort last rather than first.
    const ranked = [...rows].sort(
      (a, b) => Number(b.matchScore ?? -1) - Number(a.matchScore ?? -1),
    );

    const candidates: CopilotCandidate[] = ranked.map((row, index) => ({
      candidateId: String(row.id),
      fullName:
        [row.firstName, row.lastName].filter(Boolean).join(' ') || undefined,
      rank: index + 1,
      matchScore:
        row.matchScore === null || row.matchScore === undefined
          ? undefined
          : Number(row.matchScore),
      compliancePassed:
        typeof row.compliancePassed === 'boolean'
          ? (row.compliancePassed as boolean)
          : undefined,
      matchedSkills: Array.isArray(row.skills) ? (row.skills as string[]) : [],
      missingSkills: this.missingSkills(
        requirement.skills ?? [],
        Array.isArray(row.skills) ? (row.skills as string[]) : [],
      ),
      totalExperience:
        row.experienceYears === null || row.experienceYears === undefined
          ? undefined
          : Number(row.experienceYears),
      location: (row.location as string) ?? undefined,
      pipelineStage: (row.status as string) ?? undefined,
      rejectionReason:
        row.status === 'REJECTED'
          ? ((row.rejectionReason as string) ?? undefined)
          : undefined,
    }));

    return {
      requirementId,
      requirementTitle: requirement.title,
      requiredSkills: requirement.skills ?? [],
      openings: requirement.openings,
      /*
       * The full pool is always sent, even for a candidate-scoped question.
       * "Why is this candidate ranked #1?" and "why did A beat B?" are only
       * answerable relative to the others, so narrowing to one candidate would
       * make the most common question unanswerable. `candidateId` is used by
       * the caller to frame the question, not to filter the evidence.
       */
      candidates,
    };
  }

  /** Required skills the candidate does not list, compared case-insensitively. */
  private missingSkills(required: string[], held: string[]): string[] {
    const owned = new Set(held.map((s) => s.trim().toLowerCase()));
    return required.filter((s) => !owned.has(s.trim().toLowerCase()));
  }
}

export { IntegrationError };
