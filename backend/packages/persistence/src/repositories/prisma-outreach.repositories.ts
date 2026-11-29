import { Injectable } from '@nestjs/common';
import { PrismaRepositoryBase } from '../prisma-repository.base';
import { PrismaService } from '../prisma.service';

/**
 * Postgres adapters for candidate email outreach (MailSettings, EmailTemplate,
 * OutreachEmail). Domain types live in @rap/recruiter's outreach module; these
 * adapters stay structurally typed, like the other platform repositories.
 */

type Row = Record<string, unknown>;

@Injectable()
export class PrismaMailSettingsRepository extends PrismaRepositoryBase<Row> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly nullableDateFields = ['verifiedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUserId(userId: string): Promise<Row | null> {
    const row = await this.prisma.mailSettings.findUnique({ where: { userId } });
    return row ? this.toDomain(row as never) : null;
  }

  async upsert(settings: Row): Promise<Row> {
    const data = this.toCreateData(settings);
    const row = await this.prisma.mailSettings.upsert({
      where: { userId: String(settings.userId) },
      create: data as never,
      update: (({ id, userId, createdAt, ...rest }) => rest)(data) as never,
    });
    return this.toDomain(row as never);
  }
}

@Injectable()
export class PrismaEmailTemplateRepository extends PrismaRepositoryBase<Row> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listByOwner(ownerId: string): Promise<Row[]> {
    const rows = await this.prisma.emailTemplate.findMany({
      where: { ownerId },
      orderBy: { updatedAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }

  async findById(id: string): Promise<Row | null> {
    const row = await this.prisma.emailTemplate.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async findByOwnerAndName(ownerId: string, name: string): Promise<Row | null> {
    const row = await this.prisma.emailTemplate.findUnique({
      where: { ownerId_name: { ownerId, name } },
    });
    return row ? this.toDomain(row as never) : null;
  }

  async create(template: Row): Promise<Row> {
    const row = await this.prisma.emailTemplate.create({ data: this.toCreateData(template) as never });
    return this.toDomain(row as never);
  }

  async update(id: string, patch: Row): Promise<Row | null> {
    const existing = await this.prisma.emailTemplate.findUnique({ where: { id } });
    if (!existing) return null;
    const row = await this.prisma.emailTemplate.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.prisma.emailTemplate.deleteMany({ where: { id } });
    return result.count > 0;
  }
}

@Injectable()
export class PrismaOutreachEmailRepository extends PrismaRepositoryBase<Row> {
  protected readonly dateFields = ['createdAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(row: Row): Promise<Row> {
    const created = await this.prisma.outreachEmail.create({ data: this.toCreateData(row) as never });
    return this.toDomain(created as never);
  }

  async findByIdempotencyKey(sentById: string, idempotencyKey: string): Promise<Row[]> {
    const rows = await this.prisma.outreachEmail.findMany({
      where: { sentById, idempotencyKey },
      orderBy: { createdAt: 'asc' },
    });
    return this.toDomainList(rows as never);
  }

  async list(filter: { candidateId?: string; requirementId?: string }): Promise<Row[]> {
    const rows = await this.prisma.outreachEmail.findMany({
      where: {
        ...(filter.candidateId ? { candidateId: filter.candidateId } : {}),
        ...(filter.requirementId ? { requirementId: filter.requirementId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return this.toDomainList(rows as never);
  }

  async findRecent(candidateId: string, templateId: string, sinceIso: string): Promise<Row[]> {
    const rows = await this.prisma.outreachEmail.findMany({
      where: {
        candidateId,
        templateId,
        status: { in: ['SENT', 'DRY_RUN'] },
        createdAt: { gte: new Date(sinceIso) },
      },
    });
    return this.toDomainList(rows as never);
  }
}
