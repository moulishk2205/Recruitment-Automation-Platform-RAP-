import { Inject, Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { ComplianceService } from '@rap/compliance';
import { RequirementService } from '@rap/employer';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  BusinessRuleViolationException,
  ComplianceFailedException,
  ErrorCode,
  ForbiddenActionException,
  generateId,
  PaginatedResult,
  reference as makeReference,
  ResourceNotFoundException,
  Role,
  SubmissionStatus,
} from '@rap/shared';
import { InterviewService } from '../interviews/interview.service';
import { ComplianceSnapshot, Submission, SubmissionTimelineEvent } from './domain/submission.entity';
import { SUBMISSION_REPOSITORY, SubmissionRepository } from './domain/submission.repository';
import { submissionStateMachine } from './domain/submission.state-machine';
import {
  CreateSubmissionDto,
  ListSubmissionsQueryDto,
  SubmissionView,
  toSubmissionView,
} from './dto/submission.dto';

/**
 * Submission workflow (RAP §5C, §6, §7). Encodes the compliance gate and the
 * recruiter → RM → AM/client chain:
 *  - only an RM may approve/reject (rule 14);
 *  - an AM cannot participate in the recruiter→RM flow (rule 15);
 *  - compliance must pass before RM submission (rules 3–12);
 *  - the timeline is append-only.
 */
@Injectable()
export class SubmissionService {
  constructor(
    @Inject(SUBMISSION_REPOSITORY) private readonly repo: SubmissionRepository,
    private readonly candidates: CandidateService,
    private readonly requirements: RequirementService,
    private readonly compliance: ComplianceService,
    private readonly interviews: InterviewService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async createDraft(dto: CreateSubmissionDto, actor?: AuthenticatedActor): Promise<SubmissionView> {
    const candidate = await this.candidates.getEntity(dto.candidateId);
    const requirement = await this.requirements.getEntity(dto.requirementId);
    const now = new Date().toISOString();
    const submission: Submission = {
      id: generateId(),
      reference: makeReference('SUB', new Date().getUTCFullYear(), Math.floor(Date.now() % 10000)),
      candidateId: candidate.id,
      candidateName: `${candidate.firstName} ${candidate.lastName}`,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      clientName: requirement.clientName,
      recruiterId: actor?.id ?? null,
      recruiterName: actor?.email ?? null,
      status: SubmissionStatus.DRAFT,
      primary: dto.primary ?? true,
      taxTerm: dto.taxTerm ?? null,
      submittedRate: dto.submittedRate ?? null,
      currency: dto.currency ?? 'USD',
      pipelineEntryId: dto.pipelineEntryId ?? null,
      compliance: null,
      rmDecisionById: null,
      rmNotes: null,
      amSubmittedById: null,
      timeline: [{ status: SubmissionStatus.DRAFT, at: now, byId: actor?.id ?? null, byRole: 'RECRUITER' }],
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.repo.create(submission);
    await this.audit.record({
      action: AuditAction.SUBMISSION_CREATED,
      actorId: actor?.id ?? null,
      targetType: 'Submission',
      targetId: created.id,
      metadata: { candidateId: candidate.id, requirementId: requirement.id, primary: created.primary },
    });
    return toSubmissionView(created);
  }

  /** Run the compliance precheck and store a snapshot (informational; non-blocking). */
  async runCompliancePrecheck(id: string, actor?: AuthenticatedActor) {
    const submission = await this.getEntityOrThrow(id);
    const result = await this.evaluate(submission);
    const snapshot = this.snapshot(result);
    const to =
      submission.status === SubmissionStatus.DRAFT || submission.status === SubmissionStatus.RM_CHANGES_REQUESTED
        ? SubmissionStatus.COMPLIANCE_REVIEW
        : submission.status;
    if (to !== submission.status) submissionStateMachine.assert(submission.status, to);
    const updated = await this.repo.update(id, {
      compliance: snapshot,
      status: to,
      timeline: this.appendTimeline(submission, to, actor, 'RECRUITER', 'compliance precheck'),
    });
    return { submission: toSubmissionView(updated!), compliance: result };
  }

  /** Submit to the Resource Manager. Enforces compliance + the AM-exclusion rule. */
  async submitToRM(id: string, actor?: AuthenticatedActor): Promise<SubmissionView> {
    const submission = await this.getEntityOrThrow(id);
    this.assertNotAmInRmFlow(actor);

    const result = await this.evaluate(submission);
    if (!result.passed) {
      const details = result.blockingReasons.map((message) => ({ field: 'compliance', message }));
      if (result.allowBackupOnly && submission.primary) {
        throw new BusinessRuleViolationException(
          'Candidate cannot be submitted as primary; mark as backup and retry.',
          ErrorCode.SUBMISSION_COMPLIANCE_FAILED,
          details,
        );
      }
      throw new ComplianceFailedException(
        'Candidate cannot be submitted until compliance checks pass.',
        details,
      );
    }

    submissionStateMachine.assert(submission.status, SubmissionStatus.PENDING_RM_APPROVAL);
    const updated = await this.repo.update(id, {
      status: SubmissionStatus.PENDING_RM_APPROVAL,
      compliance: this.snapshot(result),
      timeline: this.appendTimeline(submission, SubmissionStatus.PENDING_RM_APPROVAL, actor, 'RECRUITER', 'submitted to RM'),
    });
    await this.requirements.incrementSubmittedCount(submission.requirementId);
    return toSubmissionView(updated!);
  }

  async rmApprove(id: string, notes: string | undefined, actor?: AuthenticatedActor): Promise<SubmissionView> {
    this.assertRmActor(actor);
    const updated = await this.decide(id, SubmissionStatus.RM_APPROVED, actor, notes, AuditAction.SUBMISSION_APPROVED);
    return toSubmissionView(updated);
  }

  async rmReject(id: string, notes: string | undefined, actor?: AuthenticatedActor): Promise<SubmissionView> {
    this.assertRmActor(actor);
    const updated = await this.decide(id, SubmissionStatus.REJECTED, actor, notes, AuditAction.SUBMISSION_REJECTED);
    return toSubmissionView(updated);
  }

  async rmRequestChanges(id: string, notes: string | undefined, actor?: AuthenticatedActor): Promise<SubmissionView> {
    this.assertRmActor(actor);
    const updated = await this.decide(id, SubmissionStatus.RM_CHANGES_REQUESTED, actor, notes, AuditAction.SUBMISSION_REVIEWED);
    return toSubmissionView(updated);
  }

  /** Account Manager submits the RM-approved candidate to the client (rule 14). */
  async amSubmitToClient(id: string, actor?: AuthenticatedActor): Promise<SubmissionView> {
    this.assertAmActor(actor);
    const submission = await this.getEntityOrThrow(id);
    submissionStateMachine.assert(submission.status, SubmissionStatus.CLIENT_SUBMITTED);
    const updated = await this.repo.update(id, {
      status: SubmissionStatus.CLIENT_SUBMITTED,
      amSubmittedById: actor?.id ?? null,
      timeline: this.appendTimeline(submission, SubmissionStatus.CLIENT_SUBMITTED, actor, 'ACCOUNT_MANAGER'),
    });
    await this.audit.record({
      action: AuditAction.SUBMISSION_CLIENT_SUBMITTED,
      actorId: actor?.id ?? null,
      targetType: 'Submission',
      targetId: id,
    });
    return toSubmissionView(updated!);
  }

  async withdraw(id: string, actor?: AuthenticatedActor): Promise<SubmissionView> {
    const submission = await this.getEntityOrThrow(id);
    submissionStateMachine.assert(submission.status, SubmissionStatus.WITHDRAWN);
    const updated = await this.repo.update(id, {
      status: SubmissionStatus.WITHDRAWN,
      timeline: this.appendTimeline(submission, SubmissionStatus.WITHDRAWN, actor, this.primaryRole(actor)),
    });
    return toSubmissionView(updated!);
  }

  async list(query: ListSubmissionsQueryDto): Promise<PaginatedResult<SubmissionView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      candidateId: query.candidateId,
      requirementId: query.requirementId,
      search: query.search,
    });
    return { ...result, items: result.items.map(toSubmissionView) };
  }

  async getById(id: string): Promise<SubmissionView> {
    return toSubmissionView(await this.getEntityOrThrow(id));
  }

  async timeline(id: string): Promise<SubmissionTimelineEvent[]> {
    return (await this.getEntityOrThrow(id)).timeline;
  }

  // ---- internals ----

  private async evaluate(submission: Submission) {
    const interviewConflict = await this.interviews.hasConflict(submission.candidateId);
    return this.compliance.evaluate(submission.candidateId, submission.requirementId, {
      taxTerm: submission.taxTerm ?? undefined,
      primary: submission.primary,
      interviewConflict,
      internalSearchPerformed: true,
    });
  }

  private snapshot(result: Awaited<ReturnType<ComplianceService['evaluate']>>): ComplianceSnapshot {
    return {
      status: result.status,
      passed: result.passed,
      allowBackupOnly: result.allowBackupOnly,
      blockingReasons: result.blockingReasons,
      evaluatedAt: new Date().toISOString(),
    };
  }

  private async decide(
    id: string,
    to: SubmissionStatus,
    actor: AuthenticatedActor | undefined,
    notes: string | undefined,
    action: AuditAction,
  ): Promise<Submission> {
    const submission = await this.getEntityOrThrow(id);
    submissionStateMachine.assert(submission.status, to);
    const updated = await this.repo.update(id, {
      status: to,
      rmDecisionById: actor?.id ?? null,
      rmNotes: notes ?? submission.rmNotes,
      timeline: this.appendTimeline(submission, to, actor, 'RESOURCE_MANAGER', notes),
    });
    await this.audit.record({
      action,
      actorId: actor?.id ?? null,
      actorRoles: actor?.roles,
      targetType: 'Submission',
      targetId: id,
      metadata: { from: submission.status, to },
    });
    return updated!;
  }

  private appendTimeline(
    submission: Submission,
    status: SubmissionStatus,
    actor: AuthenticatedActor | undefined,
    role: string | null,
    note?: string,
  ): SubmissionTimelineEvent[] {
    return [
      ...submission.timeline,
      { status, at: new Date().toISOString(), byId: actor?.id ?? null, byRole: role, note },
    ];
  }

  private hasRole(actor: AuthenticatedActor | undefined, role: Role): boolean {
    return !!actor?.roles?.includes(role);
  }

  private isAdmin(actor?: AuthenticatedActor): boolean {
    return this.hasRole(actor, Role.ADMIN) || this.hasRole(actor, Role.SUPER_ADMIN);
  }

  private primaryRole(actor?: AuthenticatedActor): string | null {
    return actor?.roles?.[0] ?? null;
  }

  private assertRmActor(actor?: AuthenticatedActor): void {
    if (!this.hasRole(actor, Role.RESOURCE_MANAGER) && !this.isAdmin(actor)) {
      throw new ForbiddenActionException('Only a Resource Manager may review or approve submissions.');
    }
  }

  private assertAmActor(actor?: AuthenticatedActor): void {
    if (!this.hasRole(actor, Role.ACCOUNT_MANAGER) && !this.isAdmin(actor)) {
      throw new ForbiddenActionException('Only an Account Manager may submit to the client.');
    }
  }

  /** Rule 15 — an AM must not participate in the recruiter→RM flow. */
  private assertNotAmInRmFlow(actor?: AuthenticatedActor): void {
    const isAm = this.hasRole(actor, Role.ACCOUNT_MANAGER);
    const isRecruiter = this.hasRole(actor, Role.RECRUITER);
    if (isAm && !isRecruiter && !this.isAdmin(actor)) {
      throw new ForbiddenActionException(
        'Account Managers cannot be part of the recruiter-to-RM submission flow.',
      );
    }
  }

  private async getEntityOrThrow(id: string): Promise<Submission> {
    const submission = await this.repo.findById(id);
    if (!submission) throw new ResourceNotFoundException('Submission', id);
    return submission;
  }
}
