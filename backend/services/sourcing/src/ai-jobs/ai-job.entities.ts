import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';

export type AiAgent =
  | 'REQUIREMENT'
  | 'SOURCING'
  | 'RESUME'
  | 'MATCHING'
  | 'COMPLIANCE'
  | 'COMMUNICATION'
  | 'ANALYTICS';

export type AiJobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

/** AI job (gap analysis §5.9). Tracks a unit of work dispatched to agents/. */
export interface AiJob {
  id: string;
  agent: AiAgent;
  status: AiJobStatus;
  entityType: string | null;
  entityId: string | null;
  promptVersionId: string | null;
  attempts: number;
  maxAttempts: number;
  inputHash: string;
  output: unknown | null;
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costEstimate: number | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  latencyMs: number | null;
  correlationId: string;
}

export interface PromptTemplate {
  id: string;
  agent: AiAgent;
  name: string;
  createdAt: string;
}

export interface PromptVersion {
  id: string;
  templateId: string;
  version: number;
  body: string;
  createdAt: string;
}

export interface FindAiJobsOptions {
  page: number;
  pageSize: number;
  status?: string;
  agent?: string;
  entityId?: string;
}

export interface AiJobRepository {
  create(job: AiJob): Promise<AiJob>;
  findById(id: string): Promise<AiJob | null>;
  update(id: string, patch: Partial<AiJob>): Promise<AiJob | null>;
  list(options: FindAiJobsOptions): Promise<PaginatedResult<AiJob>>;
  all(): Promise<AiJob[]>;
}

export interface PromptRepository {
  listTemplates(): Promise<PromptTemplate[]>;
  createTemplate(t: PromptTemplate): Promise<PromptTemplate>;
  addVersion(v: PromptVersion): Promise<PromptVersion>;
  versions(templateId: string): Promise<PromptVersion[]>;
}

export const AI_JOB_REPOSITORY = Symbol('AI_JOB_REPOSITORY');
export const PROMPT_REPOSITORY = Symbol('PROMPT_REPOSITORY');

@Injectable()
export class InMemoryAiJobRepository implements AiJobRepository {
  private readonly store = new InMemoryStore<AiJob>();
  async create(job: AiJob) { return this.store.create(job); }
  async findById(id: string) { return this.store.findById(id) ?? null; }
  async update(id: string, patch: Partial<AiJob>) { return this.store.update(id, patch) ?? null; }
  async all() { return this.store.findAll(); }
  async list(options: FindAiJobsOptions): Promise<PaginatedResult<AiJob>> {
    const predicate = (j: AiJob): boolean => {
      if (options.status && j.status !== options.status) return false;
      if (options.agent && j.agent !== options.agent) return false;
      if (options.entityId && j.entityId !== options.entityId) return false;
      return true;
    };
    const compare = (a: AiJob, b: AiJob): number => (a.queuedAt < b.queuedAt ? 1 : a.queuedAt > b.queuedAt ? -1 : 0);
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}

@Injectable()
export class InMemoryPromptRepository implements PromptRepository {
  private readonly templates = new InMemoryStore<PromptTemplate>();
  private readonly versionStore = new InMemoryStore<PromptVersion>();
  async listTemplates() { return this.templates.findAll(); }
  async createTemplate(t: PromptTemplate) { return this.templates.create(t); }
  async addVersion(v: PromptVersion) { return this.versionStore.create(v); }
  async versions(templateId: string) { return this.versionStore.filter((v) => v.templateId === templateId); }
}
