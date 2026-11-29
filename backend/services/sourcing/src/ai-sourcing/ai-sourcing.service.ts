import { Inject, Injectable } from '@nestjs/common';
import { CREWAI_CLIENT, CrewAiClient } from '@rap/integrations';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  generateId,
  RequestContextStore,
  ResourceNotFoundException,
} from '@rap/shared';
import {
  AI_SOURCING_JOB_REPOSITORY,
  AISourcingJob,
  AISourcingJobRepository,
} from './ai-sourcing-job.entity';

/** The requirement context handed to the AI agents (workflow §9 — the full JD). */
export interface SourcingContext {
  requirementId: string;
  reqId: string;
  title: string;
  clientName: string;
  jd: string | null;
  skills: string[];
  location: string;
  employmentType: string;
  minExperienceYears: number | null;
  workAuthorizationsAllowed: string[];
  priority: string;
  openings: number;
}

/**
 * Per-requirement AI sourcing (recruiter workflow §7–§10, §16).
 *
 * The backend NEVER scrapes or calls an LLM itself — it records a sourcing job
 * and dispatches the full requirement context to the external agents/ service
 * via the CrewAI client. When agents are unconfigured the job is recorded and
 * left QUEUED with an honest note (no fabricated candidates). Runs are versioned.
 */
@Injectable()
export class AISourcingService {
  constructor(
    @Inject(AI_SOURCING_JOB_REPOSITORY) private readonly repo: AISourcingJobRepository,
    @Inject(CREWAI_CLIENT) private readonly crewai: CrewAiClient,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async start(ctx: SourcingContext, actor?: AuthenticatedActor): Promise<AISourcingJob> {
    const now = new Date().toISOString();
    const job = await this.repo.create({
      id: generateId(),
      requirementId: ctx.requirementId,
      reqId: ctx.reqId,
      status: 'QUEUED',
      currentStep: 'Queued',
      dispatched: false,
      totalProfilesFound: 0,
      profilesProcessed: 0,
      candidateIds: [],
      errorLog: null,
      createdBy: actor?.id ?? null,
      startedAt: now,
      completedAt: null,
    });

    // Dispatch the FULL JD context to agents/ (never just "Java Developer").
    const result = await this.crewai
      .dispatch({
        jobId: job.id,
        agent: 'SOURCING',
        input: ctx,
        correlationId: RequestContextStore.correlationId,
      })
      .catch((e) => ({ accepted: false, reason: String(e) }));

    const updated = await this.repo.update(job.id, {
      dispatched: result.accepted,
      status: result.accepted ? 'RUNNING' : 'QUEUED',
      currentStep: result.accepted ? 'Searching LinkedIn' : 'Queued',
      errorLog: result.accepted ? null : result.reason ?? 'Agents service not configured.',
    });

    await this.audit.record({
      action: AuditAction.AI_RECOMMENDATION_GENERATED,
      actorId: actor?.id ?? null,
      targetType: 'Requirement',
      targetId: ctx.requirementId,
      metadata: { stage: 'sourcing_started', reqId: ctx.reqId, dispatched: result.accepted },
    });

    return updated ?? job;
  }

  latest(requirementId: string): Promise<AISourcingJob | null> {
    return this.repo.latestForRequirement(requirementId);
  }

  history(requirementId: string): Promise<AISourcingJob[]> {
    return this.repo.historyForRequirement(requirementId);
  }

  async status(requirementId: string): Promise<{
    requirementId: string;
    status: string;
    currentStep: string;
    totalProfilesFound: number;
    profilesProcessed: number;
    startedAt: string | null;
    completedAt: string | null;
    note: string | null;
  }> {
    const job = await this.repo.latestForRequirement(requirementId);
    if (!job) {
      return {
        requirementId,
        status: 'NONE',
        currentStep: 'Queued',
        totalProfilesFound: 0,
        profilesProcessed: 0,
        startedAt: null,
        completedAt: null,
        note: 'No sourcing has been run for this requirement yet.',
      };
    }
    return {
      requirementId,
      status: job.status,
      currentStep: job.currentStep,
      totalProfilesFound: job.totalProfilesFound,
      profilesProcessed: job.profilesProcessed,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      note: job.errorLog,
    };
  }

  async getJobOrThrow(id: string): Promise<AISourcingJob> {
    const job = await this.repo.findById(id);
    if (!job) throw new ResourceNotFoundException('AISourcingJob', id);
    return job;
  }
}
