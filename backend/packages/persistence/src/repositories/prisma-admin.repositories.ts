import { Injectable } from '@nestjs/common';
import type { AuditRecord } from '@rap/shared';
import type {
  AuditLogRepository,
  BillingRepository,
  Escalation,
  EscalationRepository,
  FindAuditOptions,
  FindInvoicesOptions,
  Invoice,
  SlaBreach,
  SlaBreachRepository,
  SlaPolicy,
  SlaPolicyRepository,
  Subscription,
  Team,
  TeamMember,
  TeamRepository,
} from '@rap/admin';
import type { PaginatedResult } from '@rap/shared';
import { PrismaRepositoryBase } from '../prisma-repository.base';
import { PrismaService } from '../prisma.service';

/**
 * Audit log persistence.
 *
 * The audit trail was previously a `Map`, so it vanished on restart — which
 * makes it not an audit trail at all. Compliance-relevant actions (submissions,
 * AI recommendations, authorization decisions) must be reconstructible after the
 * fact, and by definition that outlives the process that recorded them.
 *
 * Append-only: there is deliberately no update or delete. A record that can be
 * edited is not evidence.
 */
@Injectable()
export class PrismaAuditLogRepository
  extends PrismaRepositoryBase<AuditRecord>
  implements AuditLogRepository
{
  protected readonly dateFields = ['timestamp'] as const;
  protected readonly jsonFields = { metadata: null };

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async append(record: AuditRecord): Promise<void> {
    /*
     * Auditing must never break the action being audited. A failed insert is
     * swallowed and reported to stderr rather than propagated: losing an audit
     * row is bad, but failing a recruiter's submission because the audit write
     * failed is worse, and the caller has no way to react usefully.
     */
    try {
      await this.prisma.auditLog.create({
        data: this.toCreateData(record) as never,
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[audit] Failed to persist audit record:', String(error));
    }
  }

  async list(options: FindAuditOptions): Promise<PaginatedResult<AuditRecord>> {
    const { page, pageSize, skip, take } = this.paging(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.action) where.action = opts.action;
    if (opts.actorId) where.actorId = opts.actorId;
    if (opts.targetType) where.targetType = opts.targetType;
    if (opts.targetId) where.targetId = opts.targetId;
    if (opts.correlationId) where.correlationId = opts.correlationId;

    // Time window, when the caller supplies one.
    const from = opts.from ?? opts.dateFrom;
    const to = opts.to ?? opts.dateTo;
    if (from || to) {
      where.timestamp = {
        ...(from ? { gte: new Date(String(from)) } : {}),
        ...(to ? { lte: new Date(String(to)) } : {}),
      };
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where: where as never }),
      this.prisma.auditLog.findMany({
        where: where as never,
        orderBy: { timestamp: 'desc' },
        skip,
        take,
      }),
    ]);

    return this.paginate(rows as never, total, page, pageSize);
  }
}

/** Invoices and subscriptions. */
@Injectable()
export class PrismaBillingRepository implements BillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  private readonly invoices = new (class extends PrismaRepositoryBase<Invoice> {
    protected readonly dateFields = ['issueDate', 'dueDate', 'createdAt', 'updatedAt'] as const;
    protected readonly nullableDateFields = ['paidAt'] as const;
    protected readonly jsonFields = { lineItems: [] };
    public toDomainPublic(row: Record<string, unknown>) { return this.toDomain(row); }
    public toCreatePublic(e: Invoice) { return this.toCreateData(e); }
    public toUpdatePublic(p: Partial<Invoice>) { return this.toUpdateData(p); }
    public pagingPublic(a?: number, b?: number) { return this.paging(a, b); }
    public paginatePublic(r: Record<string, unknown>[], t: number, p: number, s: number) {
      return this.paginate(r, t, p, s);
    }
  })();

  private readonly subscriptions = new (class extends PrismaRepositoryBase<Subscription> {
    protected readonly dateFields = ['renewsAt', 'createdAt', 'updatedAt'] as const;
    public toDomainPublic(row: Record<string, unknown>) { return this.toDomain(row); }
    public toCreatePublic(e: Subscription) { return this.toCreateData(e); }
  })();

  async createInvoice(invoice: Invoice): Promise<Invoice> {
    const row = await this.prisma.invoice.create({
      data: this.invoices.toCreatePublic(invoice) as never,
    });
    return this.invoices.toDomainPublic(row as never);
  }

  async findInvoice(id: string): Promise<Invoice | null> {
    const row = await this.prisma.invoice.findUnique({ where: { id } });
    return row ? this.invoices.toDomainPublic(row as never) : null;
  }

  async updateInvoice(id: string, patch: Partial<Invoice>): Promise<Invoice | null> {
    const existing = await this.prisma.invoice.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.invoice.update({
      where: { id },
      data: this.invoices.toUpdatePublic(patch) as never,
    });
    return this.invoices.toDomainPublic(row as never);
  }

  async listInvoices(options: FindInvoicesOptions): Promise<PaginatedResult<Invoice>> {
    const { page, pageSize, skip, take } = this.invoices.pagingPublic(
      (options as { page?: number }).page,
      (options as { pageSize?: number }).pageSize,
    );
    const opts = options as unknown as Record<string, unknown>;

    const where: Record<string, unknown> = {};
    if (opts.status) where.status = opts.status;
    if (opts.organizationId) where.organizationId = opts.organizationId;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where: where as never }),
      this.prisma.invoice.findMany({
        where: where as never,
        orderBy: { issueDate: 'desc' },
        skip,
        take,
      }),
    ]);

    return this.invoices.paginatePublic(rows as never, total, page, pageSize);
  }

  async listSubscriptions(organizationId?: string): Promise<Subscription[]> {
    const rows = await this.prisma.subscription.findMany({
      where: organizationId ? { organizationId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.subscriptions.toDomainPublic(r as never));
  }

  async upsertSubscription(sub: Subscription): Promise<Subscription> {
    const data = this.subscriptions.toCreatePublic(sub);
    const row = await this.prisma.subscription.upsert({
      where: { id: sub.id },
      create: data as never,
      // `id` and `createdAt` are not re-applied on update.
      update: (({ id, createdAt, ...rest }) => rest)(data as Record<string, unknown>) as never,
    });
    return this.subscriptions.toDomainPublic(row as never);
  }
}

/** SLA policies. */
@Injectable()
export class PrismaSlaPolicyRepository
  extends PrismaRepositoryBase<SlaPolicy>
  implements SlaPolicyRepository
{
  protected readonly dateFields = ['createdAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(policy: SlaPolicy): Promise<SlaPolicy> {
    const row = await this.prisma.slaPolicy.create({
      data: this.toCreateData(policy) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<SlaPolicy | null> {
    const row = await this.prisma.slaPolicy.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(id: string, patch: Partial<SlaPolicy>): Promise<SlaPolicy | null> {
    const existing = await this.prisma.slaPolicy.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.slaPolicy.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(): Promise<SlaPolicy[]> {
    const rows = await this.prisma.slaPolicy.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return this.toDomainList(rows as never);
  }
}

/** SLA breaches. Recorded by the operations worker; read-only to callers. */
@Injectable()
export class PrismaSlaBreachRepository
  extends PrismaRepositoryBase<SlaBreach>
  implements SlaBreachRepository
{
  protected readonly dateFields = ['dueAt'] as const;
  protected readonly nullableDateFields = ['breachedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(filter: {
    status?: string;
    severity?: string;
    ownerId?: string;
  }): Promise<SlaBreach[]> {
    const where: Record<string, unknown> = {};
    if (filter.status) where.status = filter.status;
    if (filter.ownerId) where.ownerId = filter.ownerId;
    // `severity` lives on the policy, not the breach, so it is not filterable
    // here without a join the interface does not expose.

    const rows = await this.prisma.slaBreach.findMany({
      where: where as never,
      // Most overdue first — the operations queue is worked in that order.
      orderBy: { dueAt: 'asc' },
      take: 500,
    });
    return this.toDomainList(rows as never);
  }
}

/** Escalations. */
@Injectable()
export class PrismaEscalationRepository
  extends PrismaRepositoryBase<Escalation>
  implements EscalationRepository
{
  protected readonly dateFields = ['raisedAt'] as const;
  protected readonly nullableDateFields = ['resolvedAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(escalation: Escalation): Promise<Escalation> {
    const row = await this.prisma.escalation.create({
      data: this.toCreateData(escalation) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Escalation | null> {
    const row = await this.prisma.escalation.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async update(id: string, patch: Partial<Escalation>): Promise<Escalation | null> {
    const existing = await this.prisma.escalation.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await this.prisma.escalation.update({
      where: { id },
      data: this.toUpdateData(patch) as never,
    });
    return this.toDomain(row as never);
  }

  async list(filter: { status?: string }): Promise<Escalation[]> {
    const rows = await this.prisma.escalation.findMany({
      where: filter.status ? { status: filter.status } : undefined,
      orderBy: { raisedAt: 'desc' },
      take: 500,
    });
    return this.toDomainList(rows as never);
  }
}

/** Teams and their membership. */
@Injectable()
export class PrismaTeamRepository
  extends PrismaRepositoryBase<Team>
  implements TeamRepository
{
  protected readonly dateFields = ['createdAt'] as const;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(team: Team): Promise<Team> {
    const row = await this.prisma.team.create({
      data: this.toCreateData(team) as never,
    });
    return this.toDomain(row as never);
  }

  async findById(id: string): Promise<Team | null> {
    const row = await this.prisma.team.findUnique({ where: { id } });
    return row ? this.toDomain(row as never) : null;
  }

  async list(): Promise<Team[]> {
    const rows = await this.prisma.team.findMany({ orderBy: { name: 'asc' } });
    return this.toDomainList(rows as never);
  }

  async addMember(member: TeamMember): Promise<void> {
    // Idempotent: re-adding an existing member is a no-op rather than a crash,
    // which is what a double-clicked "Add" button produces.
    await this.prisma.teamMember.upsert({
      where: {
        teamId_userId: { teamId: member.teamId, userId: member.userId },
      },
      create: {
        teamId: member.teamId,
        userId: member.userId,
        addedAt: member.addedAt ? new Date(member.addedAt) : new Date(),
      } as never,
      update: {},
    });
  }

  async removeMember(teamId: string, userId: string): Promise<void> {
    await this.prisma.teamMember.deleteMany({ where: { teamId, userId } });
  }

  async members(teamId: string): Promise<TeamMember[]> {
    const rows = await this.prisma.teamMember.findMany({
      where: { teamId },
      orderBy: { addedAt: 'asc' },
    });
    return rows.map((r) => ({
      ...r,
      addedAt: r.addedAt instanceof Date ? r.addedAt.toISOString() : r.addedAt,
    })) as unknown as TeamMember[];
  }
}
