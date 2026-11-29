import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

export type ExportType = 'EEOC' | 'OFCCP' | 'FUNNEL' | 'SOURCE_PERFORMANCE' | 'PLATFORM_OVERVIEW' | 'REVENUE';
export type ExportFormat = 'CSV' | 'XLSX' | 'JSON';
export type ExportStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

/** Async export job (gap analysis §5.10). Queue-backed in production (BullMQ). */
export interface ExportJob {
  id: string;
  type: ExportType;
  format: ExportFormat;
  status: ExportStatus;
  filters: Record<string, unknown> | null;
  output: unknown | null;
  downloadUrl: string | null;
  error: string | null;
  expiresAt: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ExportJobRepository {
  create(job: ExportJob): Promise<ExportJob>;
  findById(id: string): Promise<ExportJob | null>;
  update(id: string, patch: Partial<ExportJob>): Promise<ExportJob | null>;
}

export const EXPORT_JOB_REPOSITORY = Symbol('EXPORT_JOB_REPOSITORY');

@Injectable()
export class InMemoryExportJobRepository implements ExportJobRepository {
  private readonly store = new InMemoryStore<ExportJob>();
  async create(job: ExportJob) { return this.store.create(job); }
  async findById(id: string) { return this.store.findById(id) ?? null; }
  async update(id: string, patch: Partial<ExportJob>) { return this.store.update(id, patch) ?? null; }
}
