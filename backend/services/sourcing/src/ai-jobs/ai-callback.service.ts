import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { AUDIT_RECORDER, AuditAction, AuditRecorder, ResourceNotFoundException } from '@rap/shared';
import { AI_JOB_REPOSITORY, AiJob, AiJobRepository } from './ai-job.entities';
import { CandidateIngestionService, RankedCandidatePayload } from './candidate-ingestion.service';

/**
 * Result of applying a callback. `duplicate` lets the controller answer 409
 * without changing state, which is what makes retries safe.
 */
export interface CallbackOutcome {
  job: AiJob;
  duplicate: boolean;
}

export interface AiCallbackPayload {
  jobId: string;
  status: string;
  agent?: string;
  entityType?: string | null;
  entityId?: string | null;
  output?: Record<string, unknown> | null;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  latencyMs?: number | null;
  attempts?: number;
  correlationId?: string | null;
  idempotencyKey: string;
}

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

/**
 * Ingests results from the external AI service (RAP §6/§7).
 *
 * This closes the loop that was previously missing: the backend created AiJobs
 * and dispatched them, but nothing ever moved a job out of QUEUED, so no AI
 * result could reach the recruiter. Every field written here is one the AiJob
 * entity already declared.
 *
 * Idempotency
 * -----------
 * The AI service retries delivery, so the same callback can arrive more than
 * once. Each terminal delivery carries a stable `idempotencyKey`; the first one
 * wins and later repeats are reported as duplicates without touching state.
 * Without this a retry would overwrite `finishedAt`, double-count attempts, and
 * re-fire the audit record.
 */
@Injectable()
export class AiCallbackService {
  private readonly logger = new Logger(AiCallbackService.name);
  /**
   * Terminal callbacks already applied, keyed by job id.
   *
   * Process-local, and deliberately a second line of defence rather than the
   * only one: the durable check is the job's own status. A repeat delivery for
   * a job already in a terminal state is rejected below even in a fresh process
   * that has never seen the key, which is what makes this correct behind a load
   * balancer.
   */
  private readonly applied = new Map<string, string>();

  constructor(
    @Inject(AI_JOB_REPOSITORY) private readonly jobs: AiJobRepository,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly config: AppConfigService,
    private readonly ingestion: CandidateIngestionService,
  ) {}

  /**
   * Verify the shared secret presented by the AI service.
   *
   * Uses the same `AI_SERVICE_API_KEY` the backend sends outbound, so one value
   * secures both directions. When it is unset the callback is refused rather
   * than left open — an unauthenticated endpoint that mutates job state and
   * stores candidate data is not an acceptable default.
   */
  verifySecret(presented: string | undefined): boolean {
    const expected = this.config.ai.apiKey?.trim();
    if (!expected) return false;
    if (!presented) return false;

    const token = presented.toLowerCase().startsWith('bearer ')
      ? presented.slice(7).trim()
      : presented.trim();

    // Length-independent comparison: a plain === leaks how many leading
    // characters matched via timing.
    if (token.length !== expected.length) return false;
    let mismatch = 0;
    for (let i = 0; i < token.length; i += 1) {
      mismatch |= token.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return mismatch === 0;
  }

  async apply(payload: AiCallbackPayload): Promise<CallbackOutcome> {
    const job = await this.jobs.findById(payload.jobId);
    if (!job) throw new ResourceNotFoundException('AiJob', payload.jobId);

    const seen = this.applied.get(payload.jobId);
    if (seen && seen === payload.idempotencyKey) {
      return { job, duplicate: true };
    }

    /*
     * A job already in a terminal state is never reopened.
     *
     * This is the durable idempotency check: it reads the job's persisted
     * status, so it holds after a restart and across processes, where the
     * in-memory key map would be empty. Without it a retried callback arriving
     * at a different replica would re-run candidate ingestion.
     */
    if (TERMINAL.has(job.status)) {
      return { job, duplicate: true };
    }

    const status = TERMINAL.has(payload.status) ? payload.status : 'RUNNING';

    const updated = await this.jobs.update(payload.jobId, {
      status: status as AiJob['status'],
      output: payload.output ?? job.output,
      error: payload.error ?? null,
      startedAt: payload.startedAt ?? job.startedAt,
      finishedAt: payload.finishedAt ?? job.finishedAt,
      latencyMs: payload.latencyMs ?? job.latencyMs,
      attempts: payload.attempts ?? job.attempts,
    });

    if (TERMINAL.has(status)) {
      this.applied.set(payload.jobId, payload.idempotencyKey);

      /** Candidates actually written by this delivery; recorded to audit. */
      let sourcedCandidates = 0;

      /*
       * Persist the candidates the run produced.
       *
       * Until this existed the results lived only inside AiJob.output: the
       * recruiter saw a count but the candidate table stayed empty, so nothing
       * could be opened, shortlisted or contacted. Done only on the first
       * terminal delivery, so a retried callback cannot double-insert.
       *
       * Restricted to SOURCING. Other agents can also report `rankedCandidates`
       * — MATCHING re-scores a requirement's existing shortlist — and those are
       * people already in the table; ingesting them would mean a matching run
       * silently editing candidate records it was only asked to score.
       */
      if (
        status === 'SUCCEEDED' &&
        job.agent === 'SOURCING' &&
        job.entityType === 'Requirement' &&
        job.entityId
      ) {
        const ranked = this.rankedCandidates(payload.output);
        if (ranked.length) {
          const outcome = await this.ingestion.ingest(job.entityId, ranked).catch((error) => {
            // Ingestion failing must not un-succeed the AI run: the result is
            // recorded and recoverable, and losing the job state as well
            // would be strictly worse.
            this.logger.error(`Candidate ingestion failed for job ${job.id}: ${String(error)}`);
            return null;
          });
          sourcedCandidates = outcome?.created ?? 0;
        }
      }

      await this.audit.record({
        action: AuditAction.AI_RECOMMENDATION_GENERATED,
        actorId: null,
        targetType: job.entityType ?? 'AiJob',
        targetId: job.entityId ?? job.id,
        metadata: {
          jobId: job.id,
          agent: job.agent,
          status,
          // Counts only — never candidate PII in the audit trail.
          candidateCount: this.candidateCount(payload.output),
          sourcedCandidates,
        },
      });
    }

    return { job: updated ?? job, duplicate: false };
  }

  private rankedCandidates(output: unknown): RankedCandidatePayload[] {
    if (!output || typeof output !== 'object') return [];
    const ranked = (output as Record<string, unknown>).rankedCandidates;
    return Array.isArray(ranked) ? (ranked as RankedCandidatePayload[]) : [];
  }

  private candidateCount(output: unknown): number {
    if (!output || typeof output !== 'object') return 0;
    const ranked = (output as Record<string, unknown>).rankedCandidates;
    return Array.isArray(ranked) ? ranked.length : 0;
  }
}
