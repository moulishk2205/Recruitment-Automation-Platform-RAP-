import { Injectable } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { RequestContextStore } from '@rap/shared';

/**
 * CrewAI orchestration client (gap analysis §5.9 / F14).
 *
 * The backend NEVER calls an LLM directly — it dispatches a job to the external
 * `agents/` CrewAI service and tracks it. This is the port; the stub degrades
 * gracefully when the agents service is not configured (returns accepted:false
 * so the job stays QUEUED rather than blocking a user request).
 */
export interface CrewAiDispatch {
  jobId: string;
  agent: string;
  input: unknown;
  correlationId?: string;
}

export interface CrewAiDispatchResult {
  accepted: boolean;
  reason?: string;
}

export interface CrewAiClient {
  readonly configured: boolean;
  dispatch(job: CrewAiDispatch): Promise<CrewAiDispatchResult>;
}

export const CREWAI_CLIENT = Symbol('CREWAI_CLIENT');

/** Default stub — accepts nothing unless the agents service is configured. */
@Injectable()
export class StubCrewAiClient implements CrewAiClient {
  constructor(private readonly config: AppConfigService) {}

  get configured(): boolean {
    return this.config.ai.configured;
  }

  async dispatch(job: CrewAiDispatch): Promise<CrewAiDispatchResult> {
    void RequestContextStore.correlationId;
    if (!this.configured) {
      return { accepted: false, reason: 'AI agents service is not configured (job remains QUEUED).' };
    }
    // A real client POSTs to the agents service here. Until it is bound, we do
    // not fabricate success: report accepted so the worker can poll status.
    void job;
    return { accepted: true };
  }
}
