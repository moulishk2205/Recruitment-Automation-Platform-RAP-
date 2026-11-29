import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  BusinessRuleViolationException,
  ErrorCode,
  generateId,
  PaginatedResult,
  Priority,
  reference as makeReference,
  RequirementStatus,
  ResourceNotFoundException,
} from '@rap/shared';
import { Requirement } from './domain/requirement.entity';
import {
  REQUIREMENT_REPOSITORY,
  RequirementRepository,
} from './domain/requirement.repository';
import { requirementStateMachine } from './domain/requirement.state-machine';
import { CreateRequirementDto } from './dto/create-requirement.dto';
import { UpdateRequirementDto } from './dto/requirement-actions.dto';
import { RequirementView, toRequirementView } from './dto/requirement.response';

/** Structural params for listing requirements (accepts ListRequirementsQueryDto). */
export interface RequirementListParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
  priority?: string;
  assignedRecruiterId?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/**
 * Requirement lifecycle application service (RAP §5D). All status changes pass
 * through the requirement state machine and emit audit events. Sourcing triggers
 * and end-client exposure follow the RAP business rules.
 */
@Injectable()
export class RequirementService {
  constructor(
    @Inject(REQUIREMENT_REPOSITORY) private readonly repo: RequirementRepository,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(dto: CreateRequirementDto, actor?: AuthenticatedActor): Promise<RequirementView> {
    const now = new Date().toISOString();
    // Server-side sequential REQ_ID (RQ-YY-NNNNNNN); never client-generated.
    const reference = await this.repo.nextReference();
    const requirement: Requirement = {
      id: generateId(),
      reference,
      title: dto.title,
      clientName: dto.clientName,
      endClientName: dto.endClientName ?? null,
      endClientVisible: false,
      location: dto.location,
      remote: dto.remote ?? false,
      employmentType: dto.employmentType,
      status: dto.openImmediately ? RequirementStatus.OPEN : RequirementStatus.DRAFT,
      priority: dto.priority ?? Priority.MEDIUM,
      openings: dto.openings,
      submittedCount: 0,
      minExperienceYears: dto.minExperienceYears ?? null,
      skills: dto.skills ?? [],
      rateMin: dto.rateMin ?? null,
      rateMax: dto.rateMax ?? null,
      currency: dto.currency ?? 'USD',
      description: dto.description ?? null,
      workAuthorizationsAllowed: dto.workAuthorizationsAllowed ?? [],
      taxTermsAllowed: dto.taxTermsAllowed ?? [],
      employerId: dto.employerId ?? actor?.id ?? null,
      vendorId: dto.vendorId ?? null,
      ownerId: actor?.id ?? null,
      ownerName: null,
      assignedRecruiterId: null,
      targetCloseDate: dto.targetCloseDate ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.repo.create(requirement);
    return toRequirementView(created);
  }

  async list(query: RequirementListParams): Promise<PaginatedResult<RequirementView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      priority: query.priority,
      assignedRecruiterId: query.assignedRecruiterId,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
    return { ...result, items: result.items.map(toRequirementView) };
  }

  async getById(id: string): Promise<RequirementView> {
    // Resolve by public REQ_ID (RQ-YY-NNNNNNN) or UUID so both forms work.
    return toRequirementView(await this.getEntityByReqId(id));
  }

  async getEntity(id: string): Promise<Requirement> {
    return this.getEntityOrThrow(id);
  }

  /**
   * Resolve a requirement by its public REQ_ID (`RQ-YY-NNNNNNN`) or its UUID.
   * Used by requirement-scoped routes (`/requirements/:reqId/...`).
   */
  async getEntityByReqId(reqId: string): Promise<Requirement> {
    const byRef = await this.repo.findByReference(reqId);
    if (byRef) return byRef;
    return this.getEntityOrThrow(reqId);
  }

  /** Requirement metrics for an employer's dashboard (RAP §5D employer analytics). */
  async metricsForEmployer(employerId: string): Promise<{
    total: number;
    open: number;
    byStatus: Record<string, number>;
    totalOpenings: number;
    totalSubmitted: number;
  }> {
    const { items } = await this.repo.list({ page: 1, pageSize: 1000, employerId });
    const byStatus: Record<string, number> = {};
    let open = 0;
    let totalOpenings = 0;
    let totalSubmitted = 0;
    for (const r of items) {
      byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      if (![RequirementStatus.CLOSED, RequirementStatus.CANCELLED, RequirementStatus.DRAFT].includes(r.status)) {
        open += 1;
      }
      totalOpenings += r.openings;
      totalSubmitted += r.submittedCount;
    }
    return { total: items.length, open, byStatus, totalOpenings, totalSubmitted };
  }

  async update(id: string, dto: UpdateRequirementDto): Promise<RequirementView> {
    const existing = await this.getEntityOrThrow(id);
    if (existing.status === RequirementStatus.CLOSED || existing.status === RequirementStatus.CANCELLED) {
      throw new BusinessRuleViolationException(
        'A closed or cancelled requirement cannot be edited.',
        ErrorCode.REQUIREMENT_ALREADY_CLOSED,
      );
    }
    const { openImmediately: _drop, ...patch } = dto;
    const updated = await this.repo.update(id, patch);
    return toRequirementView(updated!);
  }

  assignRecruiter(id: string, recruiterId: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.ASSIGNED, actor, AuditAction.REQUIREMENT_ASSIGNED, {
      assignedRecruiterId: recruiterId,
    });
  }

  accept(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.ACCEPTED, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
  }

  decline(id: string, reason: string | undefined, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.OPEN, actor, AuditAction.REQUIREMENT_STATUS_CHANGED, {
      assignedRecruiterId: null,
    }, { reason });
  }

  open(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.OPEN, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
  }

  hold(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.ON_HOLD, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
  }

  close(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.CLOSED, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
  }

  cancel(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    return this.transition(id, RequirementStatus.CANCELLED, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
  }

  /** Move an accepted requirement into sourcing (AI sourcing job wired in Phase 6). */
  async startSourcing(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    const view = await this.transition(id, RequirementStatus.SOURCING, actor, AuditAction.REQUIREMENT_STATUS_CHANGED);
    // A SourcingRequest + AI job is created by services/sourcing in Phase 6.
    return view;
  }

  /** Reveal the end-client identity to vendors (RM/AM only — business rule 10). */
  async authorizeEndClientExposure(id: string, actor?: AuthenticatedActor): Promise<RequirementView> {
    await this.getEntityOrThrow(id);
    const updated = await this.repo.update(id, { endClientVisible: true });
    await this.audit.record({
      action: AuditAction.REQUIREMENT_STATUS_CHANGED,
      actorId: actor?.id ?? null,
      targetType: 'Requirement',
      targetId: id,
      metadata: { endClientExposureAuthorized: true },
    });
    return toRequirementView(updated!);
  }

  async incrementSubmittedCount(id: string): Promise<void> {
    const existing = await this.repo.findById(id);
    if (existing) await this.repo.update(id, { submittedCount: existing.submittedCount + 1 });
  }

  countByStatus(): Promise<Record<string, number>> {
    return this.repo.countByStatus();
  }

  // ---- internals ----

  private async transition(
    id: string,
    to: RequirementStatus,
    actor: AuthenticatedActor | undefined,
    action: AuditAction,
    extraPatch: Partial<Requirement> = {},
    meta: Record<string, unknown> = {},
  ): Promise<RequirementView> {
    const existing = await this.getEntityOrThrow(id);
    requirementStateMachine.assert(existing.status, to);
    const updated = await this.repo.update(id, { status: to, ...extraPatch });
    await this.audit.record({
      action,
      actorId: actor?.id ?? null,
      actorRoles: actor?.roles,
      targetType: 'Requirement',
      targetId: id,
      metadata: { from: existing.status, to, ...meta },
    });
    return toRequirementView(updated!);
  }

  private async getEntityOrThrow(id: string): Promise<Requirement> {
    const requirement = await this.repo.findById(id);
    if (!requirement) throw new ResourceNotFoundException('Requirement', id);
    return requirement;
  }
}
