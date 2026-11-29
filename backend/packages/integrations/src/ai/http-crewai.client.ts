import { Injectable } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { RequestContextStore } from '@rap/shared';
import { HttpClient } from '../http/http-client';
import { IntegrationError } from '../http/integration-error';
import { CrewAiClient, CrewAiDispatch, CrewAiDispatchResult } from './crewai.client';

/**
 * Real HTTP client for the external AI agents service (RAP §6).
 *
 * Replaces `StubCrewAiClient`, which reported `{accepted: true}` without making
 * any request — a dispatch appeared to succeed while nothing had been
 * dispatched, and the job then sat in QUEUED forever.
 *
 * Two things this client gets right that the stub could not:
 *
 * 1. **It sends the full context.** The AI service holds no database and cannot
 *    resolve a bare `requirementId`. The caller's `input` (the complete
 *    requirement plus any internal candidates) is forwarded as-is, which is the
 *    rule the sourcing service already stated for itself:
 *    "Dispatch the FULL JD context to agents/ (never just 'Java Developer')."
 *
 * 2. **It supplies a callback URL.** Sourcing runs far longer than an HTTP
 *    timeout, so the AI service reports completion back to
 *    `POST /ai/jobs/:id/callback` rather than making the caller wait.
 */
@Injectable()
export class HttpCrewAiClient implements CrewAiClient {
  private readonly http: HttpClient;

  constructor(private readonly config: AppConfigService) {
    this.http = new HttpClient({
      service: 'ai-agents',
      baseUrl: config.ai.baseUrl,
      apiKey: config.ai.apiKey,
      // Only the *acceptance* of the job is awaited here (the AI service
      // returns 202 immediately), so this timeout does not bound the work.
      timeoutMs: config.ai.timeoutMs,
      maxRetries: config.ai.maxRetries,
    });
  }

  get configured(): boolean {
    return this.http.configured;
  }

  async dispatch(job: CrewAiDispatch): Promise<CrewAiDispatchResult> {
    if (!this.configured) {
      return {
        accepted: false,
        reason: 'AI agents service is not configured (job remains QUEUED).',
      };
    }

    const input = (job.input ?? {}) as Record<string, unknown>;

    try {
      await this.http.request<{ jobId: string; status: string }>({
        method: 'POST',
        path: 'v1/sourcing-jobs',
        body: {
          ...input,
          // The AI service echoes this back so the callback lands on the right
          // AiJob row.
          backendJobId: job.jobId,
          callbackUrl: this.callbackUrl(job.jobId),
          correlationId: job.correlationId ?? RequestContextStore.correlationId,
        },
      });

      return { accepted: true };
    } catch (error) {
      // A dispatch failure must never fail the recruiter's request. The job
      // stays QUEUED with an honest reason and can be retried.
      const reason =
        error instanceof IntegrationError
          ? `${error.kind}: ${error.message}`
          : 'AI agents service could not be reached.';
      return { accepted: false, reason };
    }
  }

  /**
   * Absolute URL the AI service posts results to.
   *
   * Requires `BACKEND_PUBLIC_URL`, since the AI service may run in a different
   * network namespace and cannot infer how to reach us. Without it we return an
   * empty string and the AI service falls back to being polled — degraded, but
   * never silently broken.
   */
  private callbackUrl(jobId: string): string {
    const base = this.config.app.publicUrl?.trim();
    if (!base) return '';
    const prefix = this.config.app.apiPrefix.replace(/^\/+|\/+$/g, '');
    return `${base.replace(/\/+$/, '')}/${prefix}/ai/jobs/${jobId}/callback`;
  }
}
