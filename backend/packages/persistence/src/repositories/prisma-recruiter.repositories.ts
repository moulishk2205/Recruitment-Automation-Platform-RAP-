import { Injectable } from '@nestjs/common';
import type {
  FindInterviewsOptions,
  FindOffersOptions,
  FindPipelineOptions,
  FindPlacementsOptions,
  Interview,
  InterviewRepository,
  Offer,
  OfferRepository,
  PipelineEntry,
  PipelineRepository,
  Placement,
  PlacementRepository,
} from '@rap/recruiter';
import type { PaginatedResult } from '@rap/shared';
import { PrismaRepositoryBase } from '../prisma-repository.base';
import { PrismaService } from '../prisma.service';

/**
 * Interview persistence.
 *
 * Interview state was previously a `Map`: a restart erased every scheduled
 * interview, its panel and its feedback. `feedback` is a Json column holding the
 * panel's structured entries, which is what interview intelligence reads.
 */
@Injectable()
export class PrismaInterviewRepository
  extends PrismaRepositoryBase<Interview>
  implements InterviewRepository
{
  protected readonly dateFields = ['scheduledAt', 'createdAt', 'updatedAt'] as const;
  protected readonly jsonFields = { feedback: null };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(interview: Interview): Promise<Interview> {
    const row = await this.prisma.interview.create({
      data: this.toCreateData(interview) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Interview | null> {
    const row = await this.prisma.interview.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(id: string, patch: Partial<Interview>): Promise<Interview | null> {
    const existing = await this.prisma.interview.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.interview.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(options: FindInterviewsOptions): Promise<PaginatedResult<Interview>> {
    const { page, pageSize, skip, take } = this.paging(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.status) where.status = opts.status;
    if (opts.candidateId) where.candidateId = opts.candidateId;
    if (opts.requirementId) where.requirementId = opts.requirementId;
    if (opts.recruiterId) where.recruiterId = opts.recruiterId;
    if (opts.mode) where.mode = opts.mode;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.interview.count({ where: where as never }),
      this.prisma.interview.findMany({
        where: where as never,
        // Soonest first: a recruiter's interview list is a schedule, not a log.
        orderBy: { scheduledAt: 'asc' },
        skip,
        take,
      }),
    ]);

    return this.paginate(rows as never, total, page, pageSize);
  }

  async findByCandidate(candidateId: string): Promise<Interview[]> {
    const rows = await this.prisma.interview.findMany({
      where: { candidateId },
      orderBy: { scheduledAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }
}

/**
 * Pipeline entry persistence.
 *
 * `(candidateId, requirementId)` is unique in the schema — a candidate occupies
 * exactly one stage per requirement. `findByCandidateAndRequirement` relies on
 * that, and `create` will reject a second entry rather than letting the same
 * person appear twice in one pipeline.
 */
@Injectable()
export class PrismaPipelineRepository
  extends PrismaRepositoryBase<PipelineEntry>
  implements PipelineRepository
{
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly jsonFields = { notes: [] };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(entry: PipelineEntry): Promise<PipelineEntry> {
    const row = await this.prisma.pipelineEntry.create({
      data: this.toCreateData(entry) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<PipelineEntry | null> {
    const row = await this.prisma.pipelineEntry.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async findByCandidateAndRequirement(
    candidateId: string,
    requirementId: string,
  ): Promise<PipelineEntry | null> {
    const row = await this.prisma.pipelineEntry.findUnique({
      where: { candidateId_requirementId: { candidateId, requirementId } },
    });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Partial<PipelineEntry>,
  ): Promise<PipelineEntry | null> {
    const existing = await this.prisma.pipelineEntry.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.pipelineEntry.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(options: FindPipelineOptions): Promise<PaginatedResult<PipelineEntry>> {
    const { page, pageSize, skip, take } = this.paging(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.stage) where.stage = opts.stage;
    if (opts.requirementId) where.requirementId = opts.requirementId;
    if (opts.candidateId) where.candidateId = opts.candidateId;
    if (opts.recruiterId) where.recruiterId = opts.recruiterId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.pipelineEntry.count({ where: where as never }),
      this.prisma.pipelineEntry.findMany({
        where: where as never,
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
    ]);

    return this.paginate(rows as never, total, page, pageSize);
  }

  async findAllForCandidate(candidateId: string): Promise<PipelineEntry[]> {
    const rows = await this.prisma.pipelineEntry.findMany({
      where: { candidateId },
      orderBy: { updatedAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }
}

/**
 * Offer persistence.
 *
 * `startDate` is a plain `String` in the schema, not a `DateTime` — an offer
 * start date is a calendar day agreed with a client, and converting it through
 * a timestamp would shift it across timezones.
 */
@Injectable()
export class PrismaOfferRepository
  extends PrismaRepositoryBase<Offer>
  implements OfferRepository
{
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(offer: Offer): Promise<Offer> {
    const row = await this.prisma.offer.create({
      data: this.toCreateData(offer) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Offer | null> {
    const row = await this.prisma.offer.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(id: string, patch: Partial<Offer>): Promise<Offer | null> {
    const existing = await this.prisma.offer.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.offer.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(options: FindOffersOptions): Promise<PaginatedResult<Offer>> {
    const { page, pageSize, skip, take } = this.paging(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.status) where.status = opts.status;
    if (opts.candidateId) where.candidateId = opts.candidateId;
    if (opts.requirementId) where.requirementId = opts.requirementId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.offer.count({ where: where as never }),
      this.prisma.offer.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);

    return this.paginate(rows as never, total, page, pageSize);
  }
}

/** Placement persistence — the end of the recruiter lifecycle. */
@Injectable()
export class PrismaPlacementRepository
  extends PrismaRepositoryBase<Placement>
  implements PlacementRepository
{
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly jsonFields = { followUps: [] };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(placement: Placement): Promise<Placement> {
    const row = await this.prisma.placement.create({
      data: this.toCreateData(placement) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Placement | null> {
    const row = await this.prisma.placement.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(id: string, patch: Partial<Placement>): Promise<Placement | null> {
    const existing = await this.prisma.placement.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.placement.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(options: FindPlacementsOptions): Promise<PaginatedResult<Placement>> {
    const { page, pageSize, skip, take } = this.paging(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.status) where.status = opts.status;
    if (opts.candidateId) where.candidateId = opts.candidateId;
    if (opts.recruiterId) where.recruiterId = opts.recruiterId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.placement.count({ where: where as never }),
      this.prisma.placement.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);

    return this.paginate(rows as never, total, page, pageSize);
  }
}
