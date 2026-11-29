import { Injectable } from '@nestjs/common';
import type {
  AISourcingJob,
  AISourcingJobRepository,
  AiJob,
  AiJobRepository,
  FindAiJobsOptions,
  PromptRepository,
  PromptTemplate,
  PromptVersion,
} from '@rap/sourcing';
import type { PaginatedResult } from '@rap/shared';
import { definedOnly, toIso, toIsoOrNull } from '../mappers';
import { PrismaService } from '../prisma.service';

/**
 * AI job persistence.
 *
 * This is what makes the AI result loop durable. Previously a job lived in a
 * process-local Map, so a restart between dispatch and callback lost the run
 * entirely — and the recruiter's screen would poll a job that no longer existed.
 * Persisting here means the callback can land against a job created by a
 * different process, which is the normal case behind a load balancer.
 */
@Injectable()
export class PrismaAiJobRepository implements AiJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  private toDomain(row: NonNullable<Awaited<ReturnType<PrismaService['aiJob']['findUnique']>>>): AiJob {
    return {
      ...row,
      queuedAt: toIso(row.queuedAt),
      startedAt: toIsoOrNull(row.startedAt),
      finishedAt: toIsoOrNull(row.finishedAt),
    } as unknown as AiJob;
  }

  async create(job: AiJob): Promise<AiJob> {
    const row = await this.prisma.aiJob.create({
      data: {
        ...(job as unknown as Record<string, unknown>),
        queuedAt: new Date(job.queuedAt),
        startedAt: job.startedAt ? new Date(job.startedAt) : null,
        finishedAt: job.finishedAt ? new Date(job.finishedAt) : null,
        output: (job.output ?? null) as never,
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<AiJob | null> {
    const row = await this.prisma.aiJob.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<AiJob>): Promise<AiJob | null> {
    const existing = await this.prisma.aiJob.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({ ...(patch as unknown as Record<string, unknown>) });
    delete (data as Record<string, unknown>).id;

    for (const key of ['queuedAt', 'startedAt', 'finishedAt']) {
      const value = data[key];
      if (typeof value === 'string') data[key] = new Date(value);
    }

    const row = await this.prisma.aiJob.update({ where: { id }, data: data as never });
    return this.toDomain(row);
  }

  async list(options: FindAiJobsOptions): Promise<PaginatedResult<AiJob>> {
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize || 20));

    const where: Record<string, unknown> = {};
    if (options.status) where.status = options.status;
    if (options.agent) where.agent = options.agent;
    if (options.entityId) where.entityId = options.entityId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.aiJob.count({ where: where as never }),
      this.prisma.aiJob.findMany({
        where: where as never,
        // Newest first: "the latest sourcing job for this requirement" is the
        // single most common read, and it must not depend on insertion order.
        orderBy: { queuedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => this.toDomain(r)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    } as PaginatedResult<AiJob>;
  }

  async all(): Promise<AiJob[]> {
    /*
     * Used by the analytics aggregates. Bounded deliberately: the metrics read
     * every job, and an unbounded scan of this table would grow without limit.
     * Ten thousand jobs is far more than any dashboard window needs.
     */
    const rows = await this.prisma.aiJob.findMany({
      orderBy: { queuedAt: 'desc' },
      take: 10_000,
    });
    return rows.map((r) => this.toDomain(r));
  }
}

/** Per-requirement sourcing job tracking. */
@Injectable()
export class PrismaAISourcingJobRepository implements AISourcingJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  private toDomain(
    row: NonNullable<Awaited<ReturnType<PrismaService['aISourcingJob']['findUnique']>>>,
  ): AISourcingJob {
    return {
      ...row,
      startedAt: toIso(row.startedAt),
      completedAt: toIsoOrNull(row.completedAt),
    } as unknown as AISourcingJob;
  }

  async create(job: AISourcingJob): Promise<AISourcingJob> {
    const row = await this.prisma.aISourcingJob.create({
      data: {
        ...(job as unknown as Record<string, unknown>),
        startedAt: job.startedAt ? new Date(job.startedAt) : new Date(),
        completedAt: job.completedAt ? new Date(job.completedAt) : null,
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<AISourcingJob | null> {
    const row = await this.prisma.aISourcingJob.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<AISourcingJob>): Promise<AISourcingJob | null> {
    const existing = await this.prisma.aISourcingJob.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({ ...(patch as unknown as Record<string, unknown>) });
    delete (data as Record<string, unknown>).id;
    for (const key of ['startedAt', 'completedAt']) {
      const value = data[key];
      if (typeof value === 'string') data[key] = new Date(value);
    }

    const row = await this.prisma.aISourcingJob.update({
      where: { id },
      data: data as never,
    });
    return this.toDomain(row);
  }

  async latestForRequirement(requirementId: string): Promise<AISourcingJob | null> {
    const row = await this.prisma.aISourcingJob.findFirst({
      where: { requirementId },
      orderBy: { startedAt: 'desc' },
    });
    return row ? this.toDomain(row) : null;
  }

  async historyForRequirement(requirementId: string): Promise<AISourcingJob[]> {
    const rows = await this.prisma.aISourcingJob.findMany({
      where: { requirementId },
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => this.toDomain(r));
  }
}

/** Prompt template/version registry. */
@Injectable()
export class PrismaPromptRepository implements PromptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listTemplates(): Promise<PromptTemplate[]> {
    const rows = await this.prisma.promptTemplate.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, createdAt: toIso(r.createdAt) })) as PromptTemplate[];
  }

  async createTemplate(template: PromptTemplate): Promise<PromptTemplate> {
    const row = await this.prisma.promptTemplate.create({
      data: {
        ...(template as unknown as Record<string, unknown>),
        createdAt: new Date(template.createdAt),
      } as never,
    });
    return { ...row, createdAt: toIso(row.createdAt) } as PromptTemplate;
  }

  async addVersion(version: PromptVersion): Promise<PromptVersion> {
    const row = await this.prisma.promptVersion.create({
      data: {
        ...(version as unknown as Record<string, unknown>),
        createdAt: new Date(version.createdAt),
      } as never,
    });
    return { ...row, createdAt: toIso(row.createdAt) } as PromptVersion;
  }

  async versions(templateId: string): Promise<PromptVersion[]> {
    const rows = await this.prisma.promptVersion.findMany({
      where: { templateId },
      // Newest version first: callers want the current prompt, not the original.
      orderBy: { version: 'desc' },
    });
    return rows.map((r) => ({ ...r, createdAt: toIso(r.createdAt) })) as PromptVersion[];
  }
}
