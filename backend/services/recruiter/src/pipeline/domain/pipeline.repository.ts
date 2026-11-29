import { PaginatedResult } from '@rap/shared';
import { PipelineEntry } from './pipeline-entry.entity';

export interface FindPipelineOptions {
  page: number;
  pageSize: number;
  requirementId?: string;
  candidateId?: string;
  stage?: string;
  recruiterId?: string;
  includeHidden?: boolean;
}

export interface PipelineRepository {
  create(entry: PipelineEntry): Promise<PipelineEntry>;
  findById(id: string): Promise<PipelineEntry | null>;
  findByCandidateAndRequirement(candidateId: string, requirementId: string): Promise<PipelineEntry | null>;
  update(id: string, patch: Partial<PipelineEntry>): Promise<PipelineEntry | null>;
  list(options: FindPipelineOptions): Promise<PaginatedResult<PipelineEntry>>;
  findAllForCandidate(candidateId: string): Promise<PipelineEntry[]>;
}

export const PIPELINE_REPOSITORY = Symbol('PIPELINE_REPOSITORY');
