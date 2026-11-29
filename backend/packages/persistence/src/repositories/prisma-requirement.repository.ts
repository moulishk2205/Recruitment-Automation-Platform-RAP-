import { Injectable } from '@nestjs/common';
import type {
  FindRequirementsOptions,
  Requirement,
  RequirementRepository,
} from '@rap/employer';
import type { PaginatedResult } from '@rap/shared';
import { definedOnly, likeLiteral, toIso, toIsoOrNull } from '../mappers';
import { PrismaService } from '../prisma.service';

type Row = NonNullable<Awaited<ReturnType<PrismaService['requirement']['findFirst']>>>;

/**
 * Requirement persistence against the real database.
 *
 * The requirement is the hub entity of the recruiter workflow: sourcing,
 * matching, submissions and interviews all hang off it, and it is the context
 * the AI service is given for every run.
 */
@Injectable()
export class PrismaRequirementRepository implements RequirementRepository {
  constructor(private readonly prisma: PrismaService) {}

  private toDomain(row: Row): Requirement {
    return {
      ...row,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      targetCloseDate: toIsoOrNull(row.targetCloseDate as Date | null),
    } as unknown as Requirement;
  }

  async create(requirement: Requirement): Promise<Requirement> {
    const row = await this.prisma.requirement.create({
      data: {
        ...(requirement as unknown as Record<string, unknown>),
        createdAt: new Date(requirement.createdAt),
        updatedAt: new Date(requirement.updatedAt),
        targetCloseDate: requirement.targetCloseDate
          ? new Date(requirement.targetCloseDate)
          : null,
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<Requirement | null> {
    const row = await this.prisma.requirement.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async findByReference(reference: string): Promise<Requirement | null> {
    // Recruiters type REQ_IDs by hand; casing must not decide whether it resolves.
    // `likeLiteral` stops a typed `%` or `_` from resolving some other requirement.
    const row = await this.prisma.requirement.findFirst({
      where: { reference: { equals: likeLiteral(reference), mode: 'insensitive' } },
    });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<Requirement>): Promise<Requirement | null> {
    const existing = await this.prisma.requirement.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({ ...(patch as unknown as Record<string, unknown>) });
    delete (data as Record<string, unknown>).id;
    delete (data as Record<string, unknown>).createdAt;
    delete (data as Record<string, unknown>).updatedAt;

    if (typeof data.targetCloseDate === 'string') {
      data.targetCloseDate = new Date(data.targetCloseDate as string);
    }

    const row = await this.prisma.requirement.update({
      where: { id },
      data: data as never,
    });
    return this.toDomain(row);
  }

  async list(options: FindRequirementsOptions): Promise<PaginatedResult<Requirement>> {
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize || 20));

    const where: Record<string, unknown> = {};
    const opts = options as unknown as Record<string, unknown>;

    if (opts.status) where.status = opts.status;
    if (opts.priority) where.priority = opts.priority;
    if (opts.employmentType) where.employmentType = opts.employmentType;
    if (opts.ownerId) where.ownerId = opts.ownerId;
    if (opts.assignedRecruiterId) where.assignedRecruiterId = opts.assignedRecruiterId;
    if (opts.employerId) where.employerId = opts.employerId;

    if (typeof opts.search === 'string' && opts.search.trim()) {
      const term = opts.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { reference: { contains: term, mode: 'insensitive' } },
        { clientName: { contains: term, mode: 'insensitive' } },
        { location: { contains: term, mode: 'insensitive' } },
        { skills: { has: term } },
      ];
    }

    const sortable = new Set([
      'createdAt', 'updatedAt', 'title', 'status', 'priority', 'targetCloseDate',
    ]);
    const sortBy = sortable.has(String(opts.sortBy)) ? String(opts.sortBy) : 'updatedAt';
    const sortOrder = opts.sortOrder === 'asc' ? 'asc' : 'desc';

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.requirement.count({ where: where as never }),
      this.prisma.requirement.findMany({
        where: where as never,
        orderBy: { [sortBy]: sortOrder } as never,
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
    } as PaginatedResult<Requirement>;
  }

  async countByStatus(): Promise<Record<string, number>> {
    // Aggregated in Postgres — counting in Node would mean loading every row.
    const grouped = await this.prisma.requirement.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return Object.fromEntries(
      grouped.map((g) => [g.status, g._count._all]),
    ) as Record<string, number>;
  }

  async nextReference(): Promise<string> {
    /*
     * Public REQ_ID: `RQ-YY-NNNNNNN`, sequential within the calendar year.
     *
     * Derived from the highest existing reference for the year rather than a
     * row count, so a deleted requirement cannot cause the next one to reuse a
     * reference that already appeared on a client-facing document.
     */
    const year = new Date().getFullYear().toString().slice(-2);
    const prefix = `RQ-${year}-`;

    const latest = await this.prisma.requirement.findFirst({
      where: { reference: { startsWith: prefix } },
      orderBy: { reference: 'desc' },
      select: { reference: true },
    });

    const lastSequence = latest
      ? Number.parseInt(latest.reference.slice(prefix.length), 10) || 0
      : 0;

    return `${prefix}${String(lastSequence + 1).padStart(7, '0')}`;
  }
}
