import { Injectable } from '@nestjs/common';
import { CandidateService, CreateCandidateDto, UpdateCandidateDto } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { AISourcingService, SourcingContext } from '@rap/sourcing';
import type { Requirement } from '@rap/employer';
import { AuthenticatedActor, PaginatedResult } from '@rap/shared';
import type { ListCandidatesQueryDto } from '@rap/candidate';

/**
 * Requirement workspace (recruiter workflow v2). App-level so it can compose the
 * Requirement (employer), Candidate (candidate), and AI-sourcing (sourcing)
 * services without a services-layer cycle. Resolves the `:reqId` path param
 * (public `RQ-YY-NNNNNNN` or UUID) to the requirement, then scopes every
 * operation to it — a requirement's candidates never mix with another's (§12).
 */
@Injectable()
export class RequirementWorkspaceService {
  constructor(
    private readonly requirements: RequirementService,
    private readonly candidates: CandidateService,
    private readonly sourcing: AISourcingService,
  ) {}

  private resolve(reqId: string): Promise<Requirement> {
    return this.requirements.getEntityByReqId(reqId);
  }

  private toContext(req: Requirement): SourcingContext {
    return {
      requirementId: req.id,
      reqId: req.reference,
      title: req.title,
      clientName: req.clientName,
      jd: req.description,
      skills: req.skills,
      location: req.location,
      employmentType: req.employmentType,
      minExperienceYears: req.minExperienceYears,
      workAuthorizationsAllowed: req.workAuthorizationsAllowed,
      priority: req.priority,
      openings: req.openings,
    };
  }

  async listCandidates(reqId: string, query: ListCandidatesQueryDto): Promise<PaginatedResult<unknown>> {
    const req = await this.resolve(reqId);
    return this.candidates.listForRequirement(req.id, query);
  }

  async addCandidate(reqId: string, dto: CreateCandidateDto, actor?: AuthenticatedActor) {
    const req = await this.resolve(reqId);
    return this.candidates.createForRequirement(req.id, dto, actor);
  }

  async getCandidate(reqId: string, candidateId: string, canReadSensitive: boolean, actor?: AuthenticatedActor) {
    const req = await this.resolve(reqId);
    return this.candidates.getInRequirement(req.id, candidateId, canReadSensitive, actor);
  }

  async updateCandidate(reqId: string, candidateId: string, dto: UpdateCandidateDto, actor?: AuthenticatedActor) {
    const req = await this.resolve(reqId);
    return this.candidates.updateInRequirement(req.id, candidateId, dto, actor);
  }

  async removeCandidate(reqId: string, candidateId: string): Promise<void> {
    const req = await this.resolve(reqId);
    await this.candidates.removeFromRequirement(req.id, candidateId);
  }

  /** Run AI sourcing for the requirement (§9). Also best-effort moves it to SOURCING. */
  async runSourcing(reqId: string, actor?: AuthenticatedActor) {
    const req = await this.resolve(reqId);
    const job = await this.sourcing.start(this.toContext(req), actor);
    await this.requirements.startSourcing(req.id, actor).catch(() => undefined);
    return job;
  }

  async aiJob(reqId: string) {
    const req = await this.resolve(reqId);
    return this.sourcing.latest(req.id);
  }

  async sourcingHistory(reqId: string) {
    const req = await this.resolve(reqId);
    return this.sourcing.history(req.id);
  }

  async sourcingStatus(reqId: string) {
    const req = await this.resolve(reqId);
    return this.sourcing.status(req.id);
  }
}
