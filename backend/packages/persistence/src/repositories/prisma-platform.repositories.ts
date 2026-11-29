import { Injectable } from '@nestjs/common';
import type { PaginatedResult } from '@rap/shared';
import { PrismaRepositoryBase } from '../prisma-repository.base';
import { PrismaService } from '../prisma.service';

/*
 * Remaining domain repositories: documents, notifications, support, vendors,
 * accounts, profiles, exports and sourcing requests.
 *
 * Domain types are imported structurally rather than by name in a few places
 * where importing the owning package here would close a cycle
 * (domain -> persistence -> domain). The shapes are still checked against the
 * repository interfaces at the binding site in each domain module.
 */

// =============================================================================
// Documents
// =============================================================================

/**
 * Document metadata persistence.
 *
 * Only the *reference* is stored — `storageKey`, filename, type, sensitivity.
 * File bytes live in object storage behind `StorageProvider`, and putting a
 * resume's contents in a Postgres row would both bloat the table and scatter
 * candidate PII across backups.
 */
@Injectable()
export class PrismaDocumentRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(doc: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.document.create({
      data: this.toCreateData(doc) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.document.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.document.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.document.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async listForOwner(
    ownerType: string,
    ownerId: string,
  ): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.document.findMany({
      where: { ownerType, ownerId },
      orderBy: { createdAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }
}

// =============================================================================
// Notifications
// =============================================================================

/**
 * Notifications, preferences, delivery records and scheduled reminders.
 *
 * Delivery records are what make "did the candidate actually get this?"
 * answerable, and `idempotencyKey` is what stops a retried send from reaching
 * someone twice. Both were previously lost on restart.
 */
@Injectable()
export class PrismaNotificationRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt'] as const;
  protected readonly jsonFields = { data: null };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(notification: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.notification.create({
      data: this.toCreateData(notification) as never,
    });
    return this.toDomain(row as never);
  }

  async listForUser(
    userId: string,
    page: number,
    pageSize: number,
    unreadOnly: boolean,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const paging = this.paging(page, pageSize);
    // Scoped to the user: a notification list is personal by definition.
    const where: Record<string, unknown> = { userId };
    if (unreadOnly) where.read = false;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.notification.count({ where: where as never }),
      this.prisma.notification.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);

    return this.paginate(rows as never, total, paging.page, paging.pageSize);
  }

  async markRead(id: string, userId: string): Promise<Record<string, unknown> | null> {
    // `updateMany` with both ids: a user must not be able to mark someone
    // else's notification read by guessing an id.
    const result = await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { read: true },
    });
    if (result.count === 0) return null;

    const row = await this.prisma.notification.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });
    return result.count;
  }

  async getPreference(userId: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.notificationPreference.findUnique({
      where: { userId },
    });
    return (row as Record<string, unknown> | null) ?? null;
  }

  async savePreference(pref: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.notificationPreference.upsert({
      where: { userId: String(pref.userId) },
      create: pref as never,
      update: (({ userId, ...rest }) => rest)(pref) as never,
    });
    return row as unknown as Record<string, unknown>;
  }

  async appendDelivery(record: Record<string, unknown>): Promise<void> {
    /*
     * Idempotent on `idempotencyKey`: a retried send must not produce a second
     * delivery row, or the audit would show a candidate contacted twice when
     * they were contacted once.
     *
     * Implemented as find-then-write rather than `upsert` because the schema
     * declares `idempotencyKey` as an @@index, not @unique — Prisma will only
     * upsert on a unique field. That leaves a narrow race under concurrent
     * retries of the same send; closing it properly needs a unique constraint
     * from the database team (see docs/DATABASE.md).
     */
    const key = String(record.idempotencyKey);
    const existing = await this.prisma.deliveryRecord.findFirst({
      where: { idempotencyKey: key },
      select: { id: true },
    });

    if (existing) {
      await this.prisma.deliveryRecord.update({
        where: { id: existing.id },
        data: {
          status: record.status,
          attempts: record.attempts,
          providerMessageId: record.providerMessageId,
        } as never,
      });
      return;
    }

    await this.prisma.deliveryRecord.create({
      data: {
        ...record,
        createdAt: record.createdAt ? new Date(String(record.createdAt)) : new Date(),
      } as never,
    });
  }

  async listDeliveries(
    page: number,
    pageSize: number,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const paging = this.paging(page, pageSize);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.deliveryRecord.count(),
      this.prisma.deliveryRecord.findMany({
        orderBy: { createdAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    return this.paginate(rows as never, total, paging.page, paging.pageSize);
  }

  async saveReminder(reminder: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data: Record<string, unknown> = {
      ...reminder,
      dueAt: new Date(String(reminder.dueAt)),
      createdAt: reminder.createdAt ? new Date(String(reminder.createdAt)) : new Date(),
    };
    // `id`/`createdAt` identify the row; re-applying them on update would be a
    // no-op at best and a clock rewrite at worst.
    const { id: _id, createdAt: _createdAt, ...updatable } = data;

    const row = await this.prisma.scheduledReminder.upsert({
      where: { id: String(reminder.id) },
      create: data as never,
      update: updatable as never,
    });
    return {
      ...row,
      dueAt: row.dueAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    } as unknown as Record<string, unknown>;
  }

  async dueReminders(nowIso: string): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.scheduledReminder.findMany({
      where: { delivered: false, dueAt: { lte: new Date(nowIso) } },
      orderBy: { dueAt: 'asc' },
      take: 200,
    });
    return rows.map((r) => ({
      ...r,
      dueAt: r.dueAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    })) as unknown as Record<string, unknown>[];
  }

  async markReminderDelivered(id: string): Promise<void> {
    await this.prisma.scheduledReminder.updateMany({
      where: { id },
      data: { delivered: true },
    });
  }
}

// =============================================================================
// Support: tickets and knowledge base
// =============================================================================

@Injectable()
export class PrismaTicketRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly jsonFields = { comments: [] };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(ticket: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.ticket.create({
      data: this.toCreateData(ticket) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.ticket.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.ticket.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.ticket.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(
    options: Record<string, unknown>,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const paging = this.paging(
      options.page as number,
      options.pageSize as number,
    );

    const where: Record<string, unknown> = {};
    if (options.status) where.status = options.status;
    if (options.priority) where.priority = options.priority;
    if (options.requesterId) where.requesterId = options.requesterId;
    if (options.assigneeId) where.assigneeId = options.assigneeId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.ticket.count({ where: where as never }),
      this.prisma.ticket.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);

    return this.paginate(rows as never, total, paging.page, paging.pageSize);
  }
}

@Injectable()
export class PrismaKbRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(article: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.kbArticle.create({
      data: this.toCreateData(article) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.kbArticle.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async findBySlug(slug: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.kbArticle.findUnique({ where: { slug } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.kbArticle.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.kbArticle.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(
    options: Record<string, unknown>,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const paging = this.paging(
      options.page as number,
      options.pageSize as number,
    );

    const where: Record<string, unknown> = {};
    if (options.category) where.category = options.category;
    if (options.published !== undefined) where.published = options.published;
    if (options.tag) where.tags = { has: options.tag };
    if (typeof options.search === 'string' && options.search.trim()) {
      const term = options.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { body: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.kbArticle.count({ where: where as never }),
      this.prisma.kbArticle.findMany({
        where: where as never,
        orderBy: { updatedAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);

    return this.paginate(rows as never, total, paging.page, paging.pageSize);
  }
}

// =============================================================================
// Vendors, accounts, profiles, exports, sourcing requests
// =============================================================================

@Injectable()
export class PrismaVendorRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly nullableDateFields = ['ncaSignedAt', 'rateConfirmedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.vendor.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async list(): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.vendor.findMany({ orderBy: { name: 'asc' } });
    return this.toDomainList(rows as never);
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.vendor.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.vendor.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }
}

@Injectable()
export class PrismaAccountRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;
  protected readonly nullableDateFields = [
    'contractStartDate',
    'contractEndDate',
  ] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(account: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.account.create({
      data: this.toCreateData(account) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.account.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.account.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.account.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(
    options: Record<string, unknown>,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const paging = this.paging(
      options.page as number,
      options.pageSize as number,
    );

    const where: Record<string, unknown> = {};
    if (options.status) where.status = options.status;
    if (options.ownerId) where.ownerId = options.ownerId;
    if (typeof options.search === 'string' && options.search.trim()) {
      where.name = { contains: options.search.trim(), mode: 'insensitive' };
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.account.count({ where: where as never }),
      this.prisma.account.findMany({
        where: where as never,
        orderBy: { name: 'asc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);

    return this.paginate(rows as never, total, paging.page, paging.pageSize);
  }

  async addContact(contact: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.accountContact.create({
      data: {
        ...contact,
        createdAt: contact.createdAt ? new Date(String(contact.createdAt)) : new Date(),
      } as never,
    });
    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
    } as unknown as Record<string, unknown>;
  }

  async listContacts(accountId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.accountContact.findMany({
      where: { accountId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })) as unknown as Record<string, unknown>[];
  }
}

@Injectable()
export class PrismaRecruiterProfileRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUserId(userId: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.recruiterProfile.findUnique({ where: { userId } });
    return row ? this.toDomain(row as never) : null;
  }

  async upsert(profile: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = this.toCreateData(profile);
    const row = await this.prisma.recruiterProfile.upsert({
      where: { userId: String(profile.userId) },
      create: data as never,
      update: (({ id, userId, createdAt, ...rest }) => rest)(data) as never,
    });
    return this.toDomain(row as never);
  }
}

@Injectable()
export class PrismaEmployerProfileRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUserId(userId: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.employerProfile.findUnique({ where: { userId } });
    return row ? this.toDomain(row as never) : null;
  }

  async upsert(profile: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = this.toCreateData(profile);
    const row = await this.prisma.employerProfile.upsert({
      where: { userId: String(profile.userId) },
      create: data as never,
      update: (({ id, userId, createdAt, ...rest }) => rest)(data) as never,
    });
    return this.toDomain(row as never);
  }
}

@Injectable()
export class PrismaExportJobRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt'] as const;
  protected readonly nullableDateFields = ['expiresAt', 'finishedAt'] as const;
  protected readonly jsonFields = { filters: null, output: null };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(job: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.exportJob.create({
      data: this.toCreateData(job) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.exportJob.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.exportJob.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.exportJob.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }
}

/** Recruiter-initiated sourcing requests (RAP §5F). */
@Injectable()
export class PrismaSourcingRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt', 'updatedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(request: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.sourcingRequest.create({
      data: this.toCreateData(request) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.sourcingRequest.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const existing = await this.prisma.sourcingRequest.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.sourcingRequest.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async listByRequirement(requirementId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.sourcingRequest.findMany({
      where: { requirementId },
      orderBy: { createdAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }
}

// =============================================================================
// Candidate-portal messaging
// =============================================================================

/**
 * Candidate ↔ recruiter message thread.
 *
 * A conversation with a candidate is a record of what was actually said to a
 * real person; losing it on restart is not acceptable even in the portal.
 */
@Injectable()
export class PrismaMessageRepository extends PrismaRepositoryBase<
  Record<string, unknown>
> {
  protected readonly dateFields = ['createdAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(message: Record<string, unknown>): Promise<Record<string, unknown>> {
    const row = await this.prisma.message.create({
      data: this.toCreateData(message) as never,
    });
    return this.toDomain(row as never);
  }

  async threadFor(candidateId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.message.findMany({
      where: { candidateId },
      // Oldest first: a thread reads in the order it was written.
      orderBy: { createdAt: 'asc' },
    });
    return this.toDomainList(rows as never);
  }

  async markThreadRead(
    candidateId: string,
    reader: 'CANDIDATE' | 'RECRUITER',
  ): Promise<void> {
    /*
     * Mark the *counterparty's* messages read. A reader has not "read" their
     * own messages, so flipping the whole thread would misreport whether the
     * other side has seen anything.
     */
    const counterpartRole = reader === 'CANDIDATE' ? 'RECRUITER' : 'CANDIDATE';
    await this.prisma.message.updateMany({
      where: { candidateId, fromRole: counterpartRole, readByCounterparty: false },
      data: { readByCounterparty: true },
    });
  }
}
