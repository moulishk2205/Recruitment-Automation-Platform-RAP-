import { Inject, Injectable } from '@nestjs/common';
import { RequirementService } from '@rap/employer';
import { PipelineService } from '@rap/recruiter';
import { AuthenticatedActor, generateId, ResourceNotFoundException, Role } from '@rap/shared';
import { UsersService } from '../users/users.service';
import {
  ESCALATION_REPOSITORY,
  Escalation,
  EscalationRepository,
  SLA_BREACH_REPOSITORY,
  SLA_POLICY_REPOSITORY,
  SlaBreach,
  SlaBreachRepository,
  SlaPolicy,
  SlaPolicyRepository,
  SlaSeverity,
} from './domain/operations.entities';

export interface RecruiterWorkload {
  recruiterId: string;
  recruiterName: string;
  activeRequirements: number;
  activeCandidates: number;
  pendingSubmissions: number;
  upcomingInterviews: number;
  capacity: number | null;
  utilizationPercent: number | null;
  slaAtRisk: number;
  slaBreached: number;
}

const ACTIVE_PIPELINE = ['SOURCED', 'SCREENING', 'COMPLIANCE_PENDING', 'READY_FOR_SUBMISSION', 'SUBMITTED', 'CLIENT_REVIEW', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'OFFER_PENDING', 'OFFER_EXTENDED'];
const ACTIVE_REQUIREMENT = ['OPEN', 'ASSIGNED', 'ACCEPTED', 'SOURCING', 'SHORTLISTED'];

/** Operations portal service (gap analysis §5.3): SLA, escalation, workload. */
@Injectable()
export class OperationsService {
  constructor(
    @Inject(SLA_POLICY_REPOSITORY) private readonly policies: SlaPolicyRepository,
    @Inject(SLA_BREACH_REPOSITORY) private readonly breaches: SlaBreachRepository,
    @Inject(ESCALATION_REPOSITORY) private readonly escalations: EscalationRepository,
    private readonly users: UsersService,
    private readonly requirements: RequirementService,
    private readonly pipeline: PipelineService,
  ) {}

  // ---- SLA policies ----
  listPolicies(): Promise<SlaPolicy[]> {
    return this.policies.list();
  }

  createPolicy(input: Omit<SlaPolicy, 'id' | 'createdAt' | 'active'> & { active?: boolean }): Promise<SlaPolicy> {
    return this.policies.create({
      ...input,
      id: generateId(),
      active: input.active ?? true,
      createdAt: new Date().toISOString(),
    });
  }

  async updatePolicy(id: string, patch: Partial<SlaPolicy>): Promise<SlaPolicy> {
    const updated = await this.policies.update(id, patch);
    if (!updated) throw new ResourceNotFoundException('SlaPolicy', id);
    return updated;
  }

  // ---- SLA breaches ----
  listBreaches(filter: { status?: string; severity?: string; ownerId?: string }): Promise<SlaBreach[]> {
    return this.breaches.list(filter);
  }

  // ---- Escalations ----
  listEscalations(filter: { status?: string }): Promise<Escalation[]> {
    return this.escalations.list(filter);
  }

  createEscalation(
    input: { reason: string; entityType: string; entityId: string; severity?: SlaSeverity; assignedTo?: string },
    actor?: AuthenticatedActor,
  ): Promise<Escalation> {
    return this.escalations.create({
      id: generateId(),
      reason: input.reason,
      entityType: input.entityType,
      entityId: input.entityId,
      raisedBy: actor?.id ?? 'system',
      raisedAt: new Date().toISOString(),
      assignedTo: input.assignedTo ?? null,
      severity: input.severity ?? 'MEDIUM',
      status: 'OPEN',
      resolvedAt: null,
      resolution: null,
    });
  }

  async acknowledgeEscalation(id: string, actor?: AuthenticatedActor): Promise<Escalation> {
    return this.transitionEscalation(id, { status: 'ACKNOWLEDGED', assignedTo: actor?.id ?? null });
  }

  async resolveEscalation(id: string, resolution: string): Promise<Escalation> {
    return this.transitionEscalation(id, {
      status: 'RESOLVED',
      resolvedAt: new Date().toISOString(),
      resolution,
    });
  }

  private async transitionEscalation(id: string, patch: Partial<Escalation>): Promise<Escalation> {
    const updated = await this.escalations.update(id, patch);
    if (!updated) throw new ResourceNotFoundException('Escalation', id);
    return updated;
  }

  // ---- Workload ----
  async workload(): Promise<RecruiterWorkload[]> {
    const recruiters = await this.users.list({ page: 1, pageSize: 200, role: Role.RECRUITER } as never);
    const allBreaches = await this.breaches.list({});
    const result: RecruiterWorkload[] = [];

    for (const r of recruiters.items) {
      const reqs = await this.requirements.list({ page: 1, pageSize: 500, assignedRecruiterId: r.id } as never);
      const activeRequirements = reqs.items.filter((x) =>
        ACTIVE_REQUIREMENT.includes((x as { domainStatus: string }).domainStatus),
      ).length;
      const stages = await this.pipeline.stageCounts({ recruiterId: r.id });
      const activeCandidates = ACTIVE_PIPELINE.reduce((sum, s) => sum + (stages[s] ?? 0), 0);
      const pendingSubmissions = (stages.SUBMITTED ?? 0) + (stages.CLIENT_REVIEW ?? 0);
      const upcomingInterviews = stages.INTERVIEW_SCHEDULED ?? 0;
      const mine = allBreaches.filter((b) => b.ownerId === r.id);

      result.push({
        recruiterId: r.id,
        recruiterName: `${r.firstName} ${r.lastName}`,
        activeRequirements,
        activeCandidates,
        pendingSubmissions,
        upcomingInterviews,
        capacity: null,
        utilizationPercent: null,
        slaAtRisk: mine.filter((b) => b.status === 'AT_RISK').length,
        slaBreached: mine.filter((b) => b.status === 'BREACHED').length,
      });
    }
    return result;
  }
}
