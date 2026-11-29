import { Injectable } from '@nestjs/common';
import { BOARD_HIDDEN_STAGES, InMemoryStore, PaginatedResult } from '@rap/shared';
import { PipelineEntry } from '../domain/pipeline-entry.entity';
import { FindPipelineOptions, PipelineRepository } from '../domain/pipeline.repository';

@Injectable()
export class InMemoryPipelineRepository implements PipelineRepository {
  private readonly store = new InMemoryStore<PipelineEntry>();

  async create(entry: PipelineEntry): Promise<PipelineEntry> {
    return this.store.create(entry);
  }

  async findById(id: string): Promise<PipelineEntry | null> {
    return this.store.findById(id) ?? null;
  }

  async findByCandidateAndRequirement(candidateId: string, requirementId: string): Promise<PipelineEntry | null> {
    return (
      this.store.findOne((e) => e.candidateId === candidateId && e.requirementId === requirementId) ?? null
    );
  }

  async update(id: string, patch: Partial<PipelineEntry>): Promise<PipelineEntry | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async findAllForCandidate(candidateId: string): Promise<PipelineEntry[]> {
    return this.store.filter((e) => e.candidateId === candidateId);
  }

  async list(options: FindPipelineOptions): Promise<PaginatedResult<PipelineEntry>> {
    const predicate = (e: PipelineEntry): boolean => {
      if (options.requirementId && e.requirementId !== options.requirementId) return false;
      if (options.candidateId && e.candidateId !== options.candidateId) return false;
      if (options.stage && e.stage !== options.stage) return false;
      if (options.recruiterId && e.recruiterId !== options.recruiterId) return false;
      if (!options.includeHidden && BOARD_HIDDEN_STAGES.includes(e.stage)) return false;
      return true;
    };
    const compare = (a: PipelineEntry, b: PipelineEntry): number =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
