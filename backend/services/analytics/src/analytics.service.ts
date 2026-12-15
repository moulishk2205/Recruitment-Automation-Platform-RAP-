import { Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { PipelineService } from '@rap/recruiter';
import { AuditService, BillingService, UsersService } from '@rap/admin';
import { AuditAction, AuthenticatedActor, generateId, PipelineStage, Role, RequirementStatus } from '@rap/shared';
import {
  ActivityEntry,
  DashboardSummary,
  FunnelStage,
  PipelineDistribution,
} from './dto/dashboard.response';

const ACTIVE_REQUIREMENT_STATUSES = [
  RequirementStatus.OPEN,
  RequirementStatus.ASSIGNED,
  RequirementStatus.ACCEPTED,
  RequirementStatus.SOURCING,
  RequirementStatus.SHORTLISTED,
];

/**
 * Analytics aggregation service (RAP §5H). Returns aggregate DTOs only — it does
 * not own raw source data; it composes read models from the requirement,
 * pipeline, and candidate services.
 */
/** How each candidate source is named in human-facing copy. */
const SOURCE_NAME: Partial<Record<string, string>> = {
  LINKEDIN: 'LinkedIn',
  DICE: 'Dice',
  MONSTER: 'Monster',
  INTERNAL: 'talent pool',
  REFERRAL: 'referral',
  DIRECT: 'direct application',
  HACKER_NEWS: 'Hacker News',
  GITHUB: 'GitHub',
  EMAIL_INBOX: 'resume inbox',
  WEB: 'the web',
};

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly requirements: RequirementService,
    private readonly pipeline: PipelineService,
    private readonly candidates: CandidateService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly billing: BillingService,
  ) {}

  // ---- Executive / platform analytics (gap analysis §5.8) ----

  async platformOverview() {
    const [users, reqCounts, candidateStatus, stages] = await Promise.all([
      this.users.list({ page: 1, pageSize: 1000 } as never),
      this.requirements.countByStatus(),
      this.candidates.statusCounts(),
      this.pipeline.stageCounts({}),
    ]);
    const totalRequirements = Object.values(reqCounts).reduce((a, b) => a + b, 0);
    const openRequirements = ACTIVE_REQUIREMENT_STATUSES.reduce((s, st) => s + (reqCounts[st] ?? 0), 0);
    const totalCandidates = Object.values(candidateStatus).reduce((a, b) => a + b, 0);
    const submissions = (stages[PipelineStage.SUBMITTED] ?? 0) + (stages[PipelineStage.CLIENT_REVIEW] ?? 0);
    const placements = stages[PipelineStage.PLACED] ?? 0;
    return {
      periodFrom: '1970-01-01T00:00:00.000Z',
      periodTo: new Date().toISOString(),
      totalUsers: users.total,
      activeUsers30d: users.items.filter((u) => (u as { lastLoginAt: string | null }).lastLoginAt).length,
      totalRequirements,
      openRequirements,
      totalCandidates,
      submissions,
      placements,
      fillRate: submissions > 0 ? Math.round((placements / submissions) * 100) : 0,
      avgTimeToFillDays: null,
    };
  }

  async orgMetrics(organizationId: string) {
    const reqMetrics = await this.requirements.metricsForEmployer(organizationId);
    return {
      organizationId,
      openRequirements: reqMetrics.open,
      totalRequirements: reqMetrics.total,
      totalSubmissions: reqMetrics.totalSubmitted,
      byStatus: reqMetrics.byStatus,
    };
  }

  async revenue() {
    const invoices = await this.billing.listInvoices({ page: 1, pageSize: 1000 });
    let invoiced = 0;
    let collected = 0;
    let outstanding = 0;
    const byMonth: Record<string, { invoiced: number; collected: number }> = {};
    for (const inv of invoices.items) {
      invoiced += inv.amount;
      if (inv.status === 'PAID') collected += inv.amount;
      if (inv.status === 'SENT' || inv.status === 'OVERDUE') outstanding += inv.amount;
      const month = inv.issueDate.slice(0, 7);
      byMonth[month] = byMonth[month] ?? { invoiced: 0, collected: 0 };
      byMonth[month].invoiced += inv.amount;
      if (inv.status === 'PAID') byMonth[month].collected += inv.amount;
    }
    return {
      periodFrom: '1970-01-01T00:00:00.000Z',
      periodTo: new Date().toISOString(),
      currency: invoices.items[0]?.currency ?? 'USD',
      invoiced,
      collected,
      outstanding,
      mrr: null,
      series: Object.entries(byMonth)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([period, v]) => ({ period, invoiced: v.invoiced, collected: v.collected })),
    };
  }

  async security() {
    const [audits, users] = await Promise.all([
      this.audit.list({ page: 1, pageSize: 1000 }),
      this.users.list({ page: 1, pageSize: 1000 } as never),
    ]);
    const failedLogins = audits.items.filter((a) => a.action === AuditAction.AUTH_LOGIN_FAILURE).length;
    const lockouts = audits.items.filter(
      (a) => a.action === AuditAction.AUTH_LOGIN_FAILURE && (a.metadata as { locked?: boolean })?.locked,
    ).length;
    const permissionChanges = audits.items.filter((a) => a.action === AuditAction.USER_ROLE_CHANGED).length;
    const mfaEnabled = users.items.filter((u) => (u as { mfaEnabled: boolean }).mfaEnabled).length;
    const privileged = users.items.filter((u) =>
      (u as { roles: Role[] }).roles.some((r) => r === Role.ADMIN || r === Role.SUPER_ADMIN),
    ).length;
    const failuresByActor: Record<string, { attempts: number; lastAt: string }> = {};
    for (const a of audits.items) {
      if (a.action !== AuditAction.AUTH_LOGIN_FAILURE) continue;
      const actor = (a.metadata as { email?: string })?.email ?? a.actorId ?? 'unknown';
      failuresByActor[actor] = failuresByActor[actor] ?? { attempts: 0, lastAt: a.timestamp };
      failuresByActor[actor].attempts += 1;
      failuresByActor[actor].lastAt = a.timestamp;
    }
    return {
      periodFrom: '1970-01-01T00:00:00.000Z',
      periodTo: new Date().toISOString(),
      failedLogins,
      lockouts,
      mfaAdoptionPercent: users.total > 0 ? Math.round((mfaEnabled / users.total) * 100) : 0,
      privilegedAccounts: privileged,
      permissionChanges,
      topFailedActors: Object.entries(failuresByActor)
        .map(([actorId, v]) => ({ actorId, attempts: v.attempts, lastAt: v.lastAt }))
        .sort((a, b) => b.attempts - a.attempts)
        .slice(0, 10),
    };
  }

  /** DashboardSummary consumed verbatim by the frontend recruiter dashboard. */
  async recruiterDashboard(actor?: AuthenticatedActor): Promise<DashboardSummary> {
    const recruiterId = actor?.id;
    const reqCounts = await this.requirements.countByStatus();
    const stage = await this.pipeline.stageCounts(recruiterId ? { recruiterId } : {});
    const candidateStatus = await this.candidates.statusCounts();

    const openRequirements = ACTIVE_REQUIREMENT_STATUSES.reduce(
      (sum, s) => sum + (reqCounts[s] ?? 0),
      0,
    );
    const submitted = (stage[PipelineStage.SUBMITTED] ?? 0) + (stage[PipelineStage.CLIENT_REVIEW] ?? 0);
    const interviewed =
      (stage[PipelineStage.INTERVIEW_SCHEDULED] ?? 0) + (stage[PipelineStage.INTERVIEW_COMPLETED] ?? 0);
    const offered = (stage[PipelineStage.OFFER_PENDING] ?? 0) + (stage[PipelineStage.OFFER_EXTENDED] ?? 0);
    const placed = stage[PipelineStage.PLACED] ?? 0;
    const activeCandidates =
      (candidateStatus.IN_PROGRESS ?? 0) + (candidateStatus.SHORTLISTED ?? 0);

    const metrics = [
      { key: 'open_requirements', label: 'Open Requirements', value: openRequirements, changePercent: null, format: 'number' as const },
      { key: 'active_candidates', label: 'Active Candidates', value: activeCandidates, changePercent: null, format: 'number' as const },
      { key: 'submissions', label: 'Submissions', value: submitted, changePercent: null, format: 'number' as const },
      { key: 'interviews', label: 'Interviews', value: interviewed, changePercent: null, format: 'number' as const },
      { key: 'placements', label: 'Placements', value: placed, changePercent: null, format: 'number' as const },
      {
        key: 'submission_to_interview',
        label: 'Submission → Interview',
        value: submitted > 0 ? Math.round((interviewed / submitted) * 100) : 0,
        changePercent: null,
        format: 'percent' as const,
      },
    ];

    /*
     * Top of the funnel is everyone RAP has found, not only the people a
     * recruiter has since dragged into a pipeline. Counting PipelineEntry rows
     * in the SOURCED stage reported "Sourced 0" while a search had just
     * returned fifteen candidates, because sourcing writes candidates, not
     * pipeline entries. Every candidate record exists because someone sourced
     * or added them, so the candidate total is the honest first stage. The
     * larger of the two is taken so a pipeline that somehow outgrows the
     * candidate table can never make the funnel shrink at its top.
     */
    const totalCandidates = Object.values(candidateStatus).reduce(
      (sum: number, n) => sum + (Number(n) || 0),
      0,
    );
    const funnel: FunnelStage[] = [
      { stage: 'SOURCED', count: Math.max(totalCandidates, stage[PipelineStage.SOURCED] ?? 0) },
      {
        stage: 'SCREENED',
        count:
          (stage[PipelineStage.SCREENING] ?? 0) +
          (stage[PipelineStage.COMPLIANCE_PENDING] ?? 0) +
          (stage[PipelineStage.READY_FOR_SUBMISSION] ?? 0),
      },
      { stage: 'SUBMITTED', count: submitted },
      { stage: 'INTERVIEWED', count: interviewed },
      { stage: 'OFFERED', count: offered },
      { stage: 'PLACED', count: placed },
    ];

    const pipeline: PipelineDistribution[] = [
      { status: 'NEW', count: candidateStatus.NEW ?? 0 },
      { status: 'IN_PROGRESS', count: candidateStatus.IN_PROGRESS ?? 0 },
      { status: 'SHORTLISTED', count: candidateStatus.SHORTLISTED ?? 0 },
      { status: 'REJECTED', count: candidateStatus.REJECTED ?? 0 },
    ];

    return { metrics, funnel, pipeline, recentActivity: await this.recentActivity() };
  }

  async adminDashboard(): Promise<DashboardSummary> {
    // Platform-wide (no recruiter scope).
    return this.recruiterDashboard(undefined);
  }

  async recruitmentFunnel(): Promise<FunnelStage[]> {
    return (await this.recruiterDashboard(undefined)).funnel;
  }

  /** Source performance — placements/sourced by candidate source. */
  async sourcePerformance(): Promise<Array<{ source: string; candidates: number }>> {
    const recent = await this.candidates.recent(1000);
    const bySource: Record<string, number> = {};
    for (const c of recent) {
      const key = c.source ?? 'UNKNOWN';
      bySource[key] = (bySource[key] ?? 0) + 1;
    }
    return Object.entries(bySource).map(([source, candidates]) => ({ source, candidates }));
  }

  /**
   * EEOC aggregate report (BRD §8.3). Aggregate-only — no discriminatory,
   * individual-level data is returned; distributions are counts across the
   * candidate pool for equal-opportunity monitoring.
   */
  async eeocReport(): Promise<{
    kind: 'EEOC';
    generatedAt: string;
    totalCandidates: number;
    byWorkAuthorization: Record<string, number>;
    bySource: Record<string, number>;
    byStatus: Record<string, number>;
    note: string;
  }> {
    const all = await this.candidates.recent(1000);
    const byWorkAuthorization: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    for (const c of all) {
      const wa = c.workAuthorization ?? 'UNSPECIFIED';
      byWorkAuthorization[wa] = (byWorkAuthorization[wa] ?? 0) + 1;
      const src = c.source ?? 'UNKNOWN';
      bySource[src] = (bySource[src] ?? 0) + 1;
      byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
    }
    return {
      kind: 'EEOC',
      generatedAt: new Date().toISOString(),
      totalCandidates: all.length,
      byWorkAuthorization,
      bySource,
      byStatus,
      note: 'Aggregate counts only; no protected-class or individual-level data is collected or reported.',
    };
  }

  /**
   * OFCCP audit-trail summary (BRD §8.3). Summarises the immutable audit log for
   * federal-contractor compliance; details remain permissioned.
   */
  async ofccpReport(): Promise<{
    kind: 'OFCCP';
    generatedAt: string;
    auditEventsByAction: Record<string, number>;
    totalAuditEvents: number;
    dataRetention: string;
  }> {
    const { items, total } = await this.audit.list({ page: 1, pageSize: 1000 });
    const byAction: Record<string, number> = {};
    for (const record of items) {
      byAction[record.action] = (byAction[record.action] ?? 0) + 1;
    }
    return {
      kind: 'OFCCP',
      generatedAt: new Date().toISOString(),
      auditEventsByAction: byAction,
      totalAuditEvents: total,
      dataRetention: 'Placement records retained a minimum of 3 years per US employment law.',
    };
  }

  /**
   * Async export job contract (RAP §8). Returns a job handle; a real deployment
   * enqueues generation to apps/worker and streams the artifact from storage.
   * Here the report is generated inline and returned with the handle.
   */
  async requestExport(
    type: 'EEOC' | 'OFCCP' | 'FUNNEL' | 'SOURCE_PERFORMANCE',
  ): Promise<{ jobId: string; type: string; status: 'COMPLETED'; generatedAt: string; report: unknown }> {
    const report =
      type === 'EEOC'
        ? await this.eeocReport()
        : type === 'OFCCP'
          ? await this.ofccpReport()
          : type === 'FUNNEL'
            ? await this.recruitmentFunnel()
            : await this.sourcePerformance();
    return {
      jobId: generateId(),
      type,
      status: 'COMPLETED',
      generatedAt: new Date().toISOString(),
      report,
    };
  }

  private async recentActivity(): Promise<ActivityEntry[]> {
    const entries: ActivityEntry[] = [];

    const reqs = await this.requirements.list({ page: 1, pageSize: 5, sortBy: 'createdAt', sortOrder: 'desc' });
    for (const r of reqs.items as Array<{ id: string; title: string; createdAt: string; ownerName: string | null }>) {
      entries.push({
        id: `act-req-${r.id}`,
        type: 'REQUIREMENT_CREATED',
        message: `Requirement "${r.title}" created`,
        occurredAt: r.createdAt,
        actor: r.ownerName,
        agent: null,
      });
    }

    /*
     * "Sourced" is dated by when the candidate was found (sourcedAt), not by
     * updatedAt: shortlisting someone touches updatedAt, and the feed then
     * claimed they had been "sourced 3 minutes ago". The source is spelled
     * the way people say it, not as the enum.
     */
    const cands = await this.candidates.recent(5);
    for (const c of cands) {
      const source = c.source ? SOURCE_NAME[c.source] ?? c.source : null;
      entries.push({
        id: `act-cand-${c.id}`,
        type: 'CANDIDATE_SOURCED',
        message: `Candidate ${c.firstName} ${c.lastName} sourced${source ? ` via ${source}` : ''}`,
        occurredAt: c.sourcedAt ?? c.updatedAt,
        actor: null,
        agent: c.matchScore != null ? 'match-agent' : null,
      });
    }

    return entries
      .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1))
      .slice(0, 8);
  }
}
