import { Injectable } from '@nestjs/common';
import type {
  FindSubmissionsOptions,
  Submission,
  SubmissionRepository,
} from '@rap/recruiter';
import type { PaginatedResult } from '@rap/shared';
import { definedOnly, fromJson, toIso } from '../mappers';
import { PrismaService } from '../prisma.service';

type Row = NonNullable<Awaited<ReturnType<PrismaService['submission']['findUnique']>>>;

/**
 * Submission persistence.
 *
 * The submission is the domain link between a candidate and a requirement, and
 * it carries the RM/AM approval chain. Its `timeline` is a Json column: an
 * ordered list of who moved it and when, which is the audit trail a client
 * dispute is settled with.
 */
@Injectable()
export class PrismaSubmissionRepository implements SubmissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  private toDomain(row: Row): Submission {
    return {
      ...row,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      timeline: fromJson(row.timeline, [] as unknown),
    } as unknown as Submission;
  }

  async create(submission: Submission): Promise<Submission> {
    const row = await this.prisma.submission.create({
      data: {
        ...(submission as unknown as Record<string, unknown>),
        createdAt: new Date(submission.createdAt),
        updatedAt: new Date(submission.updatedAt),
        timeline: ((submission as unknown as Record<string, unknown>).timeline ?? []) as never,
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<Submission | null> {
    const row = await this.prisma.submission.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<Submission>): Promise<Submission | null> {
    const existing = await this.prisma.submission.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({ ...(patch as unknown as Record<string, unknown>) });
    delete (data as Record<string, unknown>).id;
    delete (data as Record<string, unknown>).createdAt;
    delete (data as Record<string, unknown>).updatedAt;

    const row = await this.prisma.submission.update({
      where: { id },
      data: data as never,
    });
    return this.toDomain(row);
  }

  async list(options: FindSubmissionsOptions): Promise<PaginatedResult<Submission>> {
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize || 20));

    const where: Record<string, unknown> = {};
    const opts = options as unknown as Record<string, unknown>;

    if (opts.status) where.status = opts.status;
    if (opts.candidateId) where.candidateId = opts.candidateId;
    if (opts.requirementId) where.requirementId = opts.requirementId;
    if (opts.recruiterId) where.recruiterId = opts.recruiterId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.submission.count({ where: where as never }),
      this.prisma.submission.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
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
    } as PaginatedResult<Submission>;
  }
}
