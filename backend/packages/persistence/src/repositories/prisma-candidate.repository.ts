import { Injectable } from '@nestjs/common';
import type {
  Candidate,
  CandidateIdentityKeys,
  CandidateRepository,
  FindCandidatesOptions,
} from '@rap/candidate';
import type { PaginatedResult } from '@rap/shared';
import { definedOnly, fromJson, likeLiteral, toDateOrNull, toIso, toIsoOrNull } from '../mappers';
import { PrismaService } from '../prisma.service';

type Row = Awaited<ReturnType<PrismaService['candidate']['findFirst']>>;

/**
 * Candidate persistence against the real database.
 *
 * Filtering, sorting and pagination all happen **in Postgres**, not in Node. The
 * in-memory adapter could afford to load everything and filter in JS; against a
 * real candidate table that is a full scan per keystroke of recruiter search.
 * The schema's indexes on `requirementId`, `status`, `email` and `updatedAt`
 * exist for exactly these queries.
 */
@Injectable()
export class PrismaCandidateRepository implements CandidateRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------------

  private toDomain(row: NonNullable<Row>): Candidate {
    return {
      ...row,
      // Domain and API DTOs use ISO strings throughout.
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      sourcedAt: toIsoOrNull(row.sourcedAt),
      references: fromJson(row.references, [] as Candidate['references']),
      // Always an array: the API contract promises `provenance: []` when none.
      provenance: Array.isArray(row.provenance)
        ? fromJson(row.provenance, [] as Candidate['provenance'])
        : [],
      communicationPreferences: fromJson(row.communicationPreferences, {
        email: true,
        sms: false,
      }),
    } as unknown as Candidate;
  }

  /** Soft-deleted rows are invisible to every read path. */
  private readonly liveOnly = { deletedAt: null };

  // ------------------------------------------------------------------

  async create(candidate: Candidate): Promise<Candidate> {
    const row = await this.prisma.candidate.create({
      data: {
        ...(candidate as unknown as Record<string, unknown>),
        createdAt: new Date(candidate.createdAt),
        updatedAt: new Date(candidate.updatedAt),
        sourcedAt: toDateOrNull(candidate.sourcedAt) ?? null,
        provenance: (candidate.provenance ?? []) as never,
        references: (candidate.references ?? []) as never,
        communicationPreferences: (candidate.communicationPreferences ?? {}) as never,
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<Candidate | null> {
    const row = await this.prisma.candidate.findFirst({
      where: { id, ...this.liveOnly },
    });
    return row ? this.toDomain(row) : null;
  }

  async findByEmail(email: string): Promise<Candidate | null> {
    const row = await this.prisma.candidate.findFirst({
      // Email is a human-entered identifier; casing must not create a duplicate.
      where: { email: { equals: likeLiteral(email), mode: 'insensitive' }, ...this.liveOnly },
    });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<Candidate>): Promise<Candidate | null> {
    const existing = await this.prisma.candidate.findFirst({
      where: { id, ...this.liveOnly },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({
      ...(patch as unknown as Record<string, unknown>),
    });
    // `id` and `createdAt` are never patchable.
    delete (data as Record<string, unknown>).id;
    delete (data as Record<string, unknown>).createdAt;
    // Let Postgres stamp it via @updatedAt rather than trusting a client clock.
    delete (data as Record<string, unknown>).updatedAt;
    if ('sourcedAt' in data) {
      // ISO string -> Date; null clears it; an unparseable value changes nothing.
      const sourcedAt = toDateOrNull(patch.sourcedAt);
      if (sourcedAt === undefined) delete (data as Record<string, unknown>).sourcedAt;
      else (data as Record<string, unknown>).sourcedAt = sourcedAt;
    }

    const row = await this.prisma.candidate.update({
      where: { id },
      data: data as never,
    });
    return this.toDomain(row);
  }

  async delete(id: string): Promise<boolean> {
    // Soft delete. A candidate row is referenced by submissions, interviews and
    // audit records; removing it would orphan a person's history.
    const result = await this.prisma.candidate.updateMany({
      where: { id, ...this.liveOnly },
      data: { deletedAt: new Date() },
    });
    return result.count > 0;
  }

  async list(options: FindCandidatesOptions): Promise<PaginatedResult<Candidate>> {
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize || 20));

    const where: Record<string, unknown> = { ...this.liveOnly };

    if (options.requirementId) where.requirementId = options.requirementId;
    if (options.status) where.status = options.status;
    if (options.workAuthorization) where.workAuthorization = options.workAuthorization;
    if (options.source) where.source = options.source;
    if (options.skill) where.skills = { has: options.skill };
    if (options.minExperienceYears != null) {
      where.experienceYears = { gte: options.minExperienceYears };
    }

    if (options.search?.trim()) {
      const term = options.search.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
        { headline: { contains: term, mode: 'insensitive' } },
        { location: { contains: term, mode: 'insensitive' } },
        { skills: { has: term } },
      ];
    }

    // Only sort on indexed/known columns — an arbitrary string here would be a
    // Prisma error at best and an unindexed sort at worst.
    const sortable = new Set([
      'createdAt', 'updatedAt', 'matchScore', 'experienceYears',
      'lastName', 'firstName', 'status',
    ]);
    const sortBy = sortable.has(options.sortBy ?? '') ? options.sortBy! : 'updatedAt';
    const sortOrder = options.sortOrder === 'asc' ? 'asc' : 'desc';

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.candidate.count({ where: where as never }),
      this.prisma.candidate.findMany({
        where: where as never,
        // Nullable sort keys put missing values last, so unscored candidates
        // never outrank scored ones.
        orderBy: (sortBy === 'matchScore' || sortBy === 'experienceYears'
          ? [{ [sortBy]: { sort: sortOrder, nulls: 'last' } }, { updatedAt: 'desc' }]
          : { [sortBy]: sortOrder }) as never,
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
    } as PaginatedResult<Candidate>;
  }

  async findManyByIds(ids: string[]): Promise<Candidate[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.candidate.findMany({
      where: { id: { in: ids }, ...this.liveOnly },
    });
    return rows.map((r) => this.toDomain(r));
  }

  async findByRequirement(requirementId: string): Promise<Candidate[]> {
    const rows = await this.prisma.candidate.findMany({
      where: { requirementId, ...this.liveOnly },
      orderBy: [{ matchScore: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map((r) => this.toDomain(r));
  }

  async findDuplicateInRequirement(
    requirementId: string,
    keys: CandidateIdentityKeys,
  ): Promise<Candidate | null> {
    /*
     * Strong identifiers only, matching the AI layer's dedup rule. Name is
     * deliberately absent: merging two people who share a name would attach one
     * person's contact details to another's history, silently. Values go
     * through `likeLiteral` so `_` / `%` in an address cannot widen the match.
     */
    const or: Record<string, unknown>[] = [];
    if (keys.email?.trim()) {
      or.push({ email: { equals: likeLiteral(keys.email.trim()), mode: 'insensitive' } });
    }
    if (keys.phone?.trim()) or.push({ phone: keys.phone.trim() });
    if (keys.linkedin?.trim()) {
      or.push({ linkedin: { equals: likeLiteral(keys.linkedin.trim()), mode: 'insensitive' } });
    }
    /*
     * Sourcing identity keys. `provenance` is a Json array, so these are jsonb
     * containment (`@>`) tests: an element carrying the same sourceUrl, or the
     * same source + sourceCandidateId, is the same person found again.
     */
    for (const sourceUrl of (keys.sourceUrls ?? []).map((u) => u.trim()).filter(Boolean)) {
      or.push({ sourceUrl: { equals: likeLiteral(sourceUrl), mode: 'insensitive' } });
      or.push({ provenance: { array_contains: [{ sourceUrl }] } });
    }
    for (const id of keys.sourceIds ?? []) {
      or.push({
        provenance: {
          array_contains: [{ source: id.source, sourceCandidateId: id.sourceCandidateId }],
        },
      });
    }
    if (!or.length) return null;

    const row = await this.prisma.candidate.findFirst({
      where: { requirementId, OR: or, ...this.liveOnly } as never,
    });
    return row ? this.toDomain(row) : null;
  }
}
