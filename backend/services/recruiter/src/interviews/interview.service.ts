import { Inject, Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { NotificationService } from '@rap/notifications';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  generateId,
  InterviewMode,
  InterviewStatus,
  NotificationType,
  PaginatedResult,
  ResourceNotFoundException,
} from '@rap/shared';
import { Interview } from './domain/interview.entity';
import { INTERVIEW_REPOSITORY, InterviewRepository } from './domain/interview.repository';
import { interviewStateMachine } from './domain/interview.state-machine';
import {
  InterviewFeedbackDto,
  InterviewView,
  ListInterviewsQueryDto,
  RequestInterviewDto,
  RescheduleInterviewDto,
  ScheduleInterviewDto,
  toInterviewView,
} from './dto/interview.dto';

const CONFLICT_WINDOW_HOURS = 48;
const ACTIVE_FOR_CONFLICT: InterviewStatus[] = [
  InterviewStatus.REQUESTED,
  InterviewStatus.SCHEDULED,
  InterviewStatus.CONFIRMED,
  InterviewStatus.COMPLETED,
];

/**
 * Interview application service (RAP §5 /interviews). Owns scheduling, status
 * transitions (validated), and outcome capture. Exposes `hasConflict()` for the
 * submission compliance gate (business rule 4) and emits reminder events that
 * apps/worker delivers (business rule 16, Phase 5).
 */
@Injectable()
export class InterviewService {
  constructor(
    @Inject(INTERVIEW_REPOSITORY) private readonly repo: InterviewRepository,
    private readonly candidates: CandidateService,
    private readonly requirements: RequirementService,
    private readonly notifications: NotificationService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async list(query: ListInterviewsQueryDto): Promise<PaginatedResult<InterviewView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      candidateId: query.candidateId,
      requirementId: query.requirementId,
      search: query.search,
      scope: query.scope,
      mode: query.mode,
    });
    return { ...result, items: result.items.map(toInterviewView) };
  }

  async getById(id: string): Promise<InterviewView> {
    return toInterviewView(await this.getEntityOrThrow(id));
  }

  async request(dto: RequestInterviewDto, actor?: AuthenticatedActor): Promise<InterviewView> {
    const base = await this.buildBase(dto.candidateId, dto.requirementId);
    const interview: Interview = {
      ...base,
      round: dto.round ?? 1,
      mode: dto.mode ?? base.mode,
      status: InterviewStatus.REQUESTED,
      scheduledAt: new Date().toISOString(),
      recruiterId: actor?.id ?? null,
    };
    const created = await this.repo.create(interview);
    return toInterviewView(created);
  }

  async schedule(dto: ScheduleInterviewDto, actor?: AuthenticatedActor): Promise<InterviewView> {
    const base = await this.buildBase(dto.candidateId, dto.requirementId);
    const interview: Interview = {
      ...base,
      round: dto.round ?? 1,
      mode: dto.mode,
      status: InterviewStatus.SCHEDULED,
      scheduledAt: dto.scheduledAt,
      timeZone: dto.timeZone ?? base.timeZone,
      durationMinutes: dto.durationMinutes,
      interviewers: dto.interviewers ?? [],
      meetingUrl: dto.meetingUrl ?? null,
      recruiterId: actor?.id ?? null,
    };
    const created = await this.repo.create(interview);
    await this.emitScheduled(created, actor);
    return toInterviewView(created);
  }

  confirm(id: string, actor?: AuthenticatedActor): Promise<InterviewView> {
    return this.transition(id, InterviewStatus.CONFIRMED, actor);
  }

  cancel(id: string, actor?: AuthenticatedActor): Promise<InterviewView> {
    return this.transition(id, InterviewStatus.CANCELLED, actor);
  }

  async reschedule(id: string, dto: RescheduleInterviewDto, actor?: AuthenticatedActor): Promise<InterviewView> {
    const existing = await this.getEntityOrThrow(id);
    interviewStateMachine.assert(existing.status, InterviewStatus.SCHEDULED);
    const updated = await this.repo.update(id, {
      status: InterviewStatus.SCHEDULED,
      scheduledAt: dto.scheduledAt,
      timeZone: dto.timeZone ?? existing.timeZone,
    });
    await this.emitScheduled(updated!, actor, true);
    return toInterviewView(updated!);
  }

  async recordOutcome(id: string, dto: InterviewFeedbackDto, actor?: AuthenticatedActor): Promise<InterviewView> {
    const existing = await this.getEntityOrThrow(id);
    const target = dto.outcome === 'COMPLETED' ? InterviewStatus.COMPLETED : InterviewStatus.NO_SHOW;
    interviewStateMachine.assert(existing.status, target);
    const updated = await this.repo.update(id, {
      status: target,
      feedback: {
        authorId: actor?.id ?? null,
        rating: dto.rating ?? null,
        recommend: dto.recommend ?? null,
        comments: dto.comments ?? '',
        createdAt: new Date().toISOString(),
      },
    });
    await this.audit.record({
      action: AuditAction.INTERVIEW_OUTCOME_RECORDED,
      actorId: actor?.id ?? null,
      targetType: 'Interview',
      targetId: id,
      metadata: { outcome: target },
    });
    return toInterviewView(updated!);
  }

  /**
   * Business rule 4: a candidate with a client interview in the last 48h or
   * scheduled in the next 48h cannot be a PRIMARY submission (backup only).
   */
  async hasConflict(candidateId: string, referenceNowMs = Date.now()): Promise<boolean> {
    const interviews = await this.repo.findByCandidate(candidateId);
    const windowMs = CONFLICT_WINDOW_HOURS * 3600 * 1000;
    return interviews.some((i) => {
      if (!ACTIVE_FOR_CONFLICT.includes(i.status)) return false;
      const delta = Math.abs(new Date(i.scheduledAt).getTime() - referenceNowMs);
      return delta <= windowMs;
    });
  }

  // ---- internals ----

  private async buildBase(candidateId: string, requirementId: string): Promise<Interview> {
    const candidate = await this.candidates.getEntity(candidateId);
    const requirement = await this.requirements.getEntity(requirementId);
    const now = new Date().toISOString();
    return {
      id: generateId(),
      candidateId: candidate.id,
      candidateName: `${candidate.firstName} ${candidate.lastName}`,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      clientName: requirement.clientName,
      round: 1,
      mode: InterviewMode.VIDEO,
      status: InterviewStatus.REQUESTED,
      scheduledAt: now,
      timeZone: candidate.timeZone,
      durationMinutes: 45,
      interviewers: [],
      meetingUrl: null,
      recruiterId: null,
      feedback: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  private async transition(id: string, to: InterviewStatus, actor?: AuthenticatedActor): Promise<InterviewView> {
    const existing = await this.getEntityOrThrow(id);
    interviewStateMachine.assert(existing.status, to);
    const updated = await this.repo.update(id, { status: to });
    return toInterviewView(updated!);
  }

  private async emitScheduled(interview: Interview, actor?: AuthenticatedActor, rescheduled = false): Promise<void> {
    await this.audit.record({
      action: AuditAction.INTERVIEW_SCHEDULED,
      actorId: actor?.id ?? null,
      targetType: 'Interview',
      targetId: interview.id,
      metadata: { scheduledAt: interview.scheduledAt, rescheduled },
    });
    // Notify the owning recruiter now, then enqueue the durable T-10m reminder
    // (business rule 16: recruiter must call the candidate 10 minutes before the
    // interview). apps/worker polls and delivers due reminders.
    if (interview.recruiterId) {
      await this.notifications
        .notify({
          userId: interview.recruiterId,
          type: NotificationType.INTERVIEW_SCHEDULED,
          title: rescheduled ? 'Interview rescheduled' : 'Interview scheduled',
          message: `${interview.candidateName} — ${interview.requirementTitle} at ${interview.scheduledAt}.`,
          data: { interviewId: interview.id },
        })
        .catch(() => undefined);

      const dueAt = new Date(
        new Date(interview.scheduledAt).getTime() - 10 * 60 * 1000,
      ).toISOString();
      await this.notifications
        .scheduleReminder({
          userId: interview.recruiterId,
          type: NotificationType.INTERVIEW_REMINDER,
          title: 'Call candidate in 10 minutes',
          message: `Call ${interview.candidateName} before the ${interview.requirementTitle} interview at ${interview.scheduledAt}. If they don't answer, trigger the backup communication.`,
          dueAt,
          data: { interviewId: interview.id, candidateId: interview.candidateId, backup: true },
        })
        .catch(() => undefined);
      await this.audit.record({
        action: AuditAction.INTERVIEW_REMINDER_SCHEDULED,
        actorId: actor?.id ?? null,
        targetType: 'Interview',
        targetId: interview.id,
        metadata: { dueAt },
      });
    }
  }

  private async getEntityOrThrow(id: string): Promise<Interview> {
    const interview = await this.repo.findById(id);
    if (!interview) throw new ResourceNotFoundException('Interview', id);
    return interview;
  }
}
