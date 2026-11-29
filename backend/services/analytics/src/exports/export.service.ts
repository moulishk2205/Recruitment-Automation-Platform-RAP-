import { Inject, Injectable } from '@nestjs/common';
import { generateId, ResourceNotFoundException } from '@rap/shared';
import { AnalyticsService } from '../analytics.service';
import {
  EXPORT_JOB_REPOSITORY,
  ExportFormat,
  ExportJob,
  ExportJobRepository,
  ExportType,
} from './export.entities';

/**
 * Export service (gap analysis §5.10 / F17). Creates an async export job and
 * generates the report. In this tier generation is synchronous and the payload
 * is stored on the job; production enqueues to BullMQ and streams a real
 * CSV/XLSX artifact from storage (the job/status/downloadUrl contract is stable).
 */
@Injectable()
export class ExportService {
  constructor(
    @Inject(EXPORT_JOB_REPOSITORY) private readonly repo: ExportJobRepository,
    private readonly analytics: AnalyticsService,
  ) {}

  async create(type: ExportType, format: ExportFormat, filters?: Record<string, unknown>): Promise<ExportJob> {
    const now = Date.now();
    const job = await this.repo.create({
      id: generateId(),
      type,
      format,
      status: 'RUNNING',
      filters: filters ?? null,
      output: null,
      downloadUrl: null,
      error: null,
      expiresAt: null,
      createdAt: new Date(now).toISOString(),
      finishedAt: null,
    });
    try {
      const output = await this.generate(type);
      const updated = await this.repo.update(job.id, {
        status: 'COMPLETED',
        output,
        downloadUrl: `/api/v1/exports/${job.id}/download`,
        expiresAt: new Date(now + 24 * 3600 * 1000).toISOString(),
        finishedAt: new Date().toISOString(),
      });
      return updated!;
    } catch (e) {
      const failed = await this.repo.update(job.id, {
        status: 'FAILED',
        error: e instanceof Error ? e.message : String(e),
        finishedAt: new Date().toISOString(),
      });
      return failed!;
    }
  }

  async getById(id: string): Promise<ExportJob> {
    const job = await this.repo.findById(id);
    if (!job) throw new ResourceNotFoundException('ExportJob', id);
    return job;
  }

  async download(id: string): Promise<unknown> {
    const job = await this.getById(id);
    if (job.status !== 'COMPLETED') {
      return { status: job.status, message: 'Export is not ready yet.' };
    }
    return job.output;
  }

  private async generate(type: ExportType): Promise<unknown> {
    switch (type) {
      case 'EEOC':
        return this.analytics.eeocReport();
      case 'OFCCP':
        return this.analytics.ofccpReport();
      case 'FUNNEL':
        return this.analytics.recruitmentFunnel();
      case 'SOURCE_PERFORMANCE':
        return this.analytics.sourcePerformance();
      case 'PLATFORM_OVERVIEW':
        return this.analytics.platformOverview();
      case 'REVENUE':
        return this.analytics.revenue();
      default:
        return {};
    }
  }
}
