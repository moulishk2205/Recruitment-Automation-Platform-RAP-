import { Injectable } from '@nestjs/common';
import {
  Candidate,
  CandidateService,
  DocumentService,
  toCandidateSensitiveView,
} from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { InterviewService, OffersService, PipelineService } from '@rap/recruiter';
import {
  PaginatedResult,
  ResourceNotFoundException,
  toFePipelineStage,
} from '@rap/shared';
import type { AuthenticatedUser } from '@rap/auth';
import { MessageService } from './messaging/message.service';

const OPEN_JOB_STATUSES = new Set(['DRAFT', 'CLOSED', 'CANCELLED']);

/**
 * Candidate self-service portal (BRD Candidate portal). An app-level feature
 * that composes the candidate, pipeline, interview, document, requirement, and
 * messaging services — kept out of services/candidate to avoid a dependency
 * cycle with services/recruiter. A CANDIDATE user is linked to their candidate
 * record by email.
 */
@Injectable()
export class CandidatePortalService {
  constructor(
    private readonly candidates: CandidateService,
    private readonly pipeline: PipelineService,
    private readonly interviews: InterviewService,
    private readonly documents: DocumentService,
    private readonly requirements: RequirementService,
    private readonly messages: MessageService,
    private readonly offers: OffersService,
  ) {}

  async myOffers(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    const result = await this.offers.list({ page: 1, pageSize: 100, candidateId: candidate.id });
    return result.items;
  }

  /** Self-service dashboard aggregate (gap analysis §5.7). */
  async dashboard(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    const [entries, interviewsResult, offersResult] = await Promise.all([
      this.pipeline.entriesForCandidate(candidate.id),
      this.interviews.list({ page: 1, pageSize: 100, candidateId: candidate.id } as never),
      this.offers.list({ page: 1, pageSize: 100, candidateId: candidate.id }),
    ]);
    const activeApplications = entries.filter(
      (e) => !['PLACED', 'REJECTED', 'WITHDRAWN'].includes(e.stage),
    ).length;
    const upcoming = interviewsResult.items
      .filter((i) => new Date(i.scheduledAt).getTime() >= Date.now())
      .sort((a, b) => (a.scheduledAt < b.scheduledAt ? -1 : 1));
    const offersPending = offersResult.items.filter((o) => o.status === 'EXTENDED').length;

    return {
      applications: entries.length,
      activeApplications,
      interviewsScheduled: upcoming.length,
      offersPending,
      profileCompletionPercent: this.profileCompletion(candidate),
      nextInterview: upcoming[0]
        ? {
            id: upcoming[0].id,
            requirementTitle: upcoming[0].requirementTitle,
            scheduledAt: upcoming[0].scheduledAt,
            mode: upcoming[0].mode,
          }
        : null,
    };
  }

  /** Merged chronological timeline of applications, interviews, and offers. */
  async timeline(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    const [entries, interviewsResult, offersResult] = await Promise.all([
      this.pipeline.entriesForCandidate(candidate.id),
      this.interviews.list({ page: 1, pageSize: 100, candidateId: candidate.id } as never),
      this.offers.list({ page: 1, pageSize: 100, candidateId: candidate.id }),
    ]);
    const events = [
      ...entries.map((e) => ({ type: 'APPLICATION', label: `Applied — ${e.requirementTitle}`, at: e.createdAt, ref: e.id })),
      ...interviewsResult.items.map((i) => ({ type: 'INTERVIEW', label: `Interview — ${i.requirementTitle}`, at: i.scheduledAt, ref: i.id })),
      ...offersResult.items.map((o) => ({ type: 'OFFER', label: `Offer ${o.status} — ${o.requirementTitle}`, at: o.createdAt, ref: o.id })),
    ];
    return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  private profileCompletion(candidate: Candidate): number {
    const checks = [
      !!candidate.phone,
      !!candidate.headline,
      !!candidate.location,
      candidate.skills.length > 0,
      !!candidate.workAuthorization,
      candidate.experienceYears != null,
      candidate.references.length >= 2,
      !!candidate.resumeCleaned,
    ];
    const done = checks.filter(Boolean).length;
    return Math.round((done / checks.length) * 100);
  }

  private async resolve(user: AuthenticatedUser): Promise<Candidate> {
    const candidate = await this.candidates.findEntityByEmail(user.email);
    if (!candidate) {
      throw new ResourceNotFoundException('Candidate profile for', user.email);
    }
    return candidate;
  }

  async myProfile(user: AuthenticatedUser) {
    return toCandidateSensitiveView(await this.resolve(user));
  }

  async updateMyProfile(user: AuthenticatedUser, patch: Partial<Candidate>) {
    const candidate = await this.resolve(user);
    const updated = await this.candidates.updateEntity(candidate.id, patch, { id: user.id });
    return toCandidateSensitiveView(updated);
  }

  async myApplications(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    const entries = await this.pipeline.entriesForCandidate(candidate.id);
    return entries.map((e) => ({
      id: e.id,
      requirementId: e.requirementId,
      requirementTitle: e.requirementTitle,
      stage: toFePipelineStage(e.stage),
      isBackup: e.isBackup,
      appliedAt: e.createdAt,
      updatedAt: e.updatedAt,
    }));
  }

  async myInterviews(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    const result = await this.interviews.list({ page: 1, pageSize: 100, candidateId: candidate.id } as never);
    return result.items;
  }

  async myDocuments(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    return this.documents.listForOwner('CANDIDATE', candidate.id);
  }

  /** Job search — open requirements only, candidate-safe projection. */
  async searchJobs(query: { page: number; pageSize: number; search?: string }): Promise<PaginatedResult<unknown>> {
    const result = await this.requirements.list({
      page: 1,
      pageSize: 1000,
      search: query.search,
    });
    const open = result.items.filter(
      (r) => !OPEN_JOB_STATUSES.has((r as { domainStatus: string }).domainStatus),
    );
    const start = (query.page - 1) * query.pageSize;
    return {
      items: open.slice(start, start + query.pageSize),
      total: open.length,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async jobDetail(id: string) {
    return this.requirements.getById(id);
  }

  async apply(user: AuthenticatedUser, requirementId: string) {
    const candidate = await this.resolve(user);
    return this.pipeline.create({ candidateId: candidate.id, requirementId } as never, { id: user.id });
  }

  // ---- Messaging ----

  async myMessages(user: AuthenticatedUser) {
    const candidate = await this.resolve(user);
    return this.messages.thread(candidate.id, 'CANDIDATE');
  }

  async sendMyMessage(user: AuthenticatedUser, body: string) {
    const candidate = await this.resolve(user);
    return this.messages.send(candidate.id, 'CANDIDATE', user.id, body, candidate.ownerId);
  }

  async recruiterThread(candidateId: string) {
    return this.messages.thread(candidateId, 'RECRUITER');
  }

  async recruiterReply(candidateId: string, recruiter: AuthenticatedUser, body: string) {
    return this.messages.send(candidateId, 'RECRUITER', recruiter.id, body, null);
  }
}
