import { Inject, Injectable } from '@nestjs/common';
import { CREWAI_CLIENT, CrewAiClient } from '@rap/integrations';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  generateId,
  PaginatedResult,
  RequestContextStore,
  ResourceNotFoundException,
} from '@rap/shared';
import {
  AI_JOB_REPOSITORY,
  AiAgent,
  AiJob,
  AiJobRepository,
  FindAiJobsOptions,
  PROMPT_REPOSITORY,
  PromptRepository,
  PromptTemplate,
  PromptVersion,
} from './ai-job.entities';

export interface CreateAiJobInput {
  agent: AiAgent;
  input: unknown;
  entityType?: string;
  entityId?: string;
  promptVersionId?: string;
}

/**
 * AI job orchestration (gap analysis §5.9). Records and tracks jobs dispatched
 * to the external agents/ CrewAI service. Never calls an LLM directly and never
 * blocks a request: if the agents service is down the job stays QUEUED.
 */
@Injectable()
export class AiJobService {
  constructor(
    @Inject(AI_JOB_REPOSITORY) private readonly jobs: AiJobRepository,
    @Inject(PROMPT_REPOSITORY) private readonly prompts: PromptRepository,
    @Inject(CREWAI_CLIENT) private readonly crewai: CrewAiClient,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(input: CreateAiJobInput, actor?: AuthenticatedActor): Promise<AiJob> {
    const now = new Date().toISOString();
    const job: AiJob = {
      id: generateId(),
      agent: input.agent,
      status: 'QUEUED',
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      promptVersionId: input.promptVersionId ?? null,
      attempts: 0,
      maxAttempts: 3,
      inputHash: this.hash(JSON.stringify(input.input ?? {})),
      output: null,
      error: null,
      tokensIn: null,
      tokensOut: null,
      costEstimate: null,
      queuedAt: now,
      startedAt: null,
      finishedAt: null,
      latencyMs: null,
      correlationId: RequestContextStore.correlationId ?? generateId(),
    };
    const created = await this.jobs.create(job);
    // Retained so a retry can re-dispatch with the same context.
    this.inputs.set(created.id, input.input);
    await this.dispatch(created);
    await this.audit.record({
      action: AuditAction.AI_RECOMMENDATION_GENERATED,
      actorId: actor?.id ?? null,
      targetType: 'AiJob',
      targetId: created.id,
      metadata: { agent: created.agent },
    });
    return (await this.jobs.findById(created.id)) ?? created;
  }

  /**
   * Dispatch payloads, kept so a retry re-sends the same context.
   *
   * In-memory alongside the in-memory job repository; it moves onto the AiJob
   * row when the database team lands persistence.
   */
  private readonly inputs = new Map<string, unknown>();

  private async dispatch(job: AiJob): Promise<void> {
    /*
     * Forward the caller's FULL payload.
     *
     * This previously sent only `{ entityId }`, which the AI service always
     * rejected with CONTEXT_REQUIRED: it holds no database and cannot turn a
     * requirement id into a requirement. The dispatching service supplies the
     * complete context, and it must survive the hop.
     */
    const payload = this.inputs.get(job.id) ?? { entityId: job.entityId };

    const result = await this.crewai
      .dispatch({ jobId: job.id, agent: job.agent, input: payload, correlationId: job.correlationId })
      .catch((e) => ({ accepted: false, reason: String(e) }));
    // The AI service may finish and call back before this dispatch returns
    // (serverless hosts run the job inline). Never overwrite a finished job.
    const latest = await this.jobs.findById(job.id);
    if (latest && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(String(latest.status))) {
      await this.jobs.update(job.id, { attempts: job.attempts + 1 });
      return;
    }
    await this.jobs.update(job.id, {
      attempts: job.attempts + 1,
      status: result.accepted ? 'RUNNING' : 'QUEUED',
      startedAt: result.accepted ? new Date().toISOString() : job.startedAt,
      error: result.accepted ? null : result.reason ?? 'not accepted',
    });
  }

  list(options: FindAiJobsOptions): Promise<PaginatedResult<AiJob>> {
    return this.jobs.list(options);
  }

  async getById(id: string): Promise<AiJob> {
    const job = await this.jobs.findById(id);
    if (!job) throw new ResourceNotFoundException('AiJob', id);
    return job;
  }

  async retry(id: string): Promise<AiJob> {
    const job = await this.getById(id);
    await this.jobs.update(id, { status: 'QUEUED', error: null, finishedAt: null });
    await this.dispatch({ ...job, attempts: job.attempts });
    return this.getById(id);
  }

  listTemplates(): Promise<PromptTemplate[]> {
    return this.prompts.listTemplates();
  }

  createTemplate(input: { agent: AiAgent; name: string; body: string }): Promise<PromptTemplate> {
    const now = new Date().toISOString();
    const template: PromptTemplate = { id: generateId(), agent: input.agent, name: input.name, createdAt: now };
    return this.prompts.createTemplate(template).then(async (t) => {
      await this.prompts.addVersion({ id: generateId(), templateId: t.id, version: 1, body: input.body, createdAt: now });
      return t;
    });
  }

  versions(templateId: string): Promise<PromptVersion[]> {
    return this.prompts.versions(templateId);
  }

  /**
   * Sourcing effectiveness, derived from completed sourcing jobs.
   *
   * Every figure is counted from real `AiJob.output` payloads. When no sourcing
   * has run the counts are zero and `hasData` is false, so the UI can show an
   * honest empty state instead of a zeroed-out chart that looks like a measured
   * result.
   */
  async sourcingEffectiveness(): Promise<{
    hasData: boolean;
    runs: number;
    succeededRuns: number;
    failedRuns: number;
    partialRuns: number;
    candidatesFound: number;
    duplicatesMerged: number;
    candidatesRejected: number;
    avgCandidatesPerRun: number;
    avgDurationSeconds: number;
    byProvider: Array<{ provider: string; succeeded: number; failed: number }>;
  }> {
    const all = await this.jobs.all();
    const sourcing = all.filter((j) => j.agent === 'SOURCING');
    const completed = sourcing.filter((j) => j.status === 'SUCCEEDED' && j.output);

    const providers = new Map<string, { succeeded: number; failed: number }>();
    const bump = (name: string, key: 'succeeded' | 'failed') => {
      const row = providers.get(name) ?? { succeeded: 0, failed: 0 };
      row[key] += 1;
      providers.set(name, row);
    };

    let candidatesFound = 0;
    let duplicatesMerged = 0;
    let candidatesRejected = 0;
    let partialRuns = 0;
    let totalDuration = 0;

    for (const job of completed) {
      const output = job.output as Record<string, unknown>;

      candidatesFound += Number(output.candidateCount ?? 0);

      const ingestion = output.ingestion as Record<string, unknown> | undefined;
      duplicatesMerged += Number(ingestion?.merged ?? 0);
      candidatesRejected += Number(ingestion?.rejected ?? 0);

      totalDuration += Number(output.durationSeconds ?? 0);

      const coverage = output.coverage as Record<string, unknown> | undefined;
      if (coverage?.isPartial) partialRuns += 1;
      for (const name of (coverage?.providersSucceeded as string[]) ?? []) bump(name, 'succeeded');
      for (const name of (coverage?.providersFailed as string[]) ?? []) bump(name, 'failed');
    }

    return {
      hasData: sourcing.length > 0,
      runs: sourcing.length,
      succeededRuns: completed.length,
      failedRuns: sourcing.filter((j) => j.status === 'FAILED').length,
      partialRuns,
      candidatesFound,
      duplicatesMerged,
      candidatesRejected,
      avgCandidatesPerRun: completed.length
        ? Math.round((candidatesFound / completed.length) * 10) / 10
        : 0,
      avgDurationSeconds: completed.length
        ? Math.round((totalDuration / completed.length) * 10) / 10
        : 0,
      byProvider: Array.from(providers.entries())
        .map(([provider, counts]) => ({ provider, ...counts }))
        .sort((a, b) => b.succeeded - a.succeeded),
    };
  }

  /** AI execution metrics for /analytics/ai-usage (gap analysis §5.8/§5.9). */
  async metrics(): Promise<{
    periodFrom: string;
    periodTo: string;
    totalJobs: number;
    succeeded: number;
    failed: number;
    retried: number;
    avgLatencyMs: number;
    totalTokens: number;
    estimatedCost: number;
    currency: string;
    byAgent: Array<{ agent: string; jobs: number; successRate: number; avgLatencyMs: number }>;
  }> {
    const all = await this.jobs.all();
    const succeeded = all.filter((j) => j.status === 'SUCCEEDED').length;
    const failed = all.filter((j) => j.status === 'FAILED').length;
    const retried = all.filter((j) => j.attempts > 1).length;
    const latencies = all.map((j) => j.latencyMs).filter((l): l is number => l != null);
    const avgLatencyMs = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
    const totalTokens = all.reduce((s, j) => s + (j.tokensIn ?? 0) + (j.tokensOut ?? 0), 0);
    const estimatedCost = Math.round(all.reduce((s, j) => s + (j.costEstimate ?? 0), 0) * 1000) / 1000;

    const agents = Array.from(new Set(all.map((j) => j.agent)));
    const byAgent = agents.map((agent) => {
      const jobs = all.filter((j) => j.agent === agent);
      const ok = jobs.filter((j) => j.status === 'SUCCEEDED').length;
      const ls = jobs.map((j) => j.latencyMs).filter((l): l is number => l != null);
      return {
        agent,
        jobs: jobs.length,
        successRate: jobs.length ? Math.round((ok / jobs.length) * 100) : 0,
        avgLatencyMs: ls.length ? Math.round(ls.reduce((a, b) => a + b, 0) / ls.length) : 0,
      };
    });

    return {
      periodFrom: '1970-01-01T00:00:00.000Z',
      periodTo: new Date().toISOString(),
      totalJobs: all.length,
      succeeded,
      failed,
      retried,
      avgLatencyMs,
      totalTokens,
      estimatedCost,
      currency: 'USD',
      byAgent,
    };
  }

  private hash(input: string): string {
    let h = 0;
    for (let i = 0; i < input.length; i += 1) {
      h = (h << 5) - h + input.charCodeAt(i);
      h |= 0;
    }
    return `h${Math.abs(h)}`;
  }
}
