import { Inject, Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  ConflictException,
  generateId,
  PaginatedResult,
  PipelineStage,
  ResourceNotFoundException,
} from '@rap/shared';
import { PipelineEntry } from './domain/pipeline-entry.entity';
import { PIPELINE_REPOSITORY, PipelineRepository } from './domain/pipeline.repository';
import { pipelineStateMachine } from './domain/pipeline.state-machine';
import {
  CreatePipelineEntryDto,
  ListPipelineQueryDto,
  PipelineCardView,
  ScreeningResultDto,
  toPipelineCard,
  TransitionStageDto,
} from './dto/pipeline.dto';

/**
 * Pipeline application service (RAP §5C). Owns pipeline entry creation, stage
 * transitions (validated by the pipeline state machine), backup marking, and
 * screening notes — all audited. Depends on Candidate + Requirement services to
 * resolve/denormalise names.
 */
@Injectable()
export class PipelineService {
  constructor(
    @Inject(PIPELINE_REPOSITORY) private readonly repo: PipelineRepository,
    private readonly candidates: CandidateService,
    private readonly requirements: RequirementService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(dto: CreatePipelineEntryDto, actor?: AuthenticatedActor): Promise<PipelineCardView> {
    const candidate = await this.candidates.getEntity(dto.candidateId);
    const requirement = await this.requirements.getEntity(dto.requirementId);

    const existing = await this.repo.findByCandidateAndRequirement(dto.candidateId, dto.requirementId);
    if (existing) {
      throw new ConflictException('This candidate is already in the pipeline for that requirement.');
    }

    const now = new Date().toISOString();
    const entry: PipelineEntry = {
      id: generateId(),
      candidateId: candidate.id,
      candidateName: `${candidate.firstName} ${candidate.lastName}`,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      stage: PipelineStage.SOURCED,
      isBackup: false,
      matchScore: candidate.matchScore,
      recruiterId: actor?.id ?? requirement.assignedRecruiterId ?? null,
      notes: [],
      screeningPassed: null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.repo.create(entry);
    await this.emit(created, PipelineStage.SOURCED, PipelineStage.SOURCED, actor, 'created');
    return toPipelineCard(created);
  }

  async list(query: ListPipelineQueryDto): Promise<PaginatedResult<PipelineCardView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      requirementId: query.requirementId,
      candidateId: query.candidateId,
      stage: query.stage,
    });
    return { ...result, items: result.items.map(toPipelineCard) };
  }

  async getById(id: string): Promise<PipelineCardView> {
    return toPipelineCard(await this.getEntityOrThrow(id));
  }

  async transition(id: string, dto: TransitionStageDto, actor?: AuthenticatedActor): Promise<PipelineCardView> {
    const entry = await this.getEntityOrThrow(id);
    pipelineStateMachine.assert(entry.stage, dto.stage);

    const notes = dto.note ? [...entry.notes, this.note(dto.note, actor)] : entry.notes;
    const updated = await this.repo.update(id, {
      stage: dto.stage,
      isBackup: dto.stage === PipelineStage.BACKUP ? true : entry.isBackup,
      notes,
    });
    await this.emit(updated!, entry.stage, dto.stage, actor);
    return toPipelineCard(updated!);
  }

  async markBackup(id: string, actor?: AuthenticatedActor): Promise<PipelineCardView> {
    return this.transition(id, { stage: PipelineStage.BACKUP }, actor);
  }

  async addNote(id: string, text: string, actor?: AuthenticatedActor): Promise<PipelineCardView> {
    const entry = await this.getEntityOrThrow(id);
    const updated = await this.repo.update(id, { notes: [...entry.notes, this.note(text, actor)] });
    return toPipelineCard(updated!);
  }

  async addScreeningResult(id: string, dto: ScreeningResultDto, actor?: AuthenticatedActor): Promise<PipelineCardView> {
    const entry = await this.getEntityOrThrow(id);
    const notes = dto.note ? [...entry.notes, this.note(`[screening ${dto.result}] ${dto.note}`, actor)] : entry.notes;
    const updated = await this.repo.update(id, { screeningPassed: dto.result === 'PASS', notes });
    return toPipelineCard(updated!);
  }

  /** All pipeline entries a candidate appears in (used by compliance rules). */
  async entriesForCandidate(candidateId: string): Promise<PipelineEntry[]> {
    return this.repo.findAllForCandidate(candidateId);
  }

  /** Stage histogram, optionally scoped to a recruiter (for dashboards). */
  async stageCounts(filter: { recruiterId?: string } = {}): Promise<Record<string, number>> {
    const all = await this.repo.list({
      page: 1,
      pageSize: 1000,
      recruiterId: filter.recruiterId,
      includeHidden: true,
    });
    const counts: Record<string, number> = {};
    for (const e of all.items) counts[e.stage] = (counts[e.stage] ?? 0) + 1;
    return counts;
  }

  private note(text: string, actor?: AuthenticatedActor) {
    return { id: generateId(), authorId: actor?.id ?? null, text, createdAt: new Date().toISOString() };
  }

  private async emit(
    entry: PipelineEntry,
    from: PipelineStage,
    to: PipelineStage,
    actor?: AuthenticatedActor,
    kind = 'transition',
  ): Promise<void> {
    await this.audit.record({
      action: AuditAction.PIPELINE_TRANSITION,
      actorId: actor?.id ?? null,
      targetType: 'PipelineEntry',
      targetId: entry.id,
      metadata: { from, to, kind, candidateId: entry.candidateId, requirementId: entry.requirementId },
    });
  }

  private async getEntityOrThrow(id: string): Promise<PipelineEntry> {
    const entry = await this.repo.findById(id);
    if (!entry) throw new ResourceNotFoundException('PipelineEntry', id);
    return entry;
  }
}
