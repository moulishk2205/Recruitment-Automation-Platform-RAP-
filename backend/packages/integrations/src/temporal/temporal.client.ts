import { Injectable } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { RapLogger } from '@rap/logger';

/**
 * Temporal workflow-orchestration boundary (RAP §11). Domain services request
 * workflow starts/signals through this interface; the real Temporal client lives
 * in apps/workflow-service. Workflows coordinate long-running processes — they do
 * NOT own business logic.
 */
export interface WorkflowStartOptions {
  workflowType: string;
  workflowId: string;
  args?: unknown[];
}

export interface WorkflowClient {
  readonly configured: boolean;
  start(options: WorkflowStartOptions): Promise<{ workflowId: string; runId: string | null }>;
  signal(workflowId: string, signalName: string, payload?: unknown): Promise<void>;
}

export const WORKFLOW_CLIENT = Symbol('WORKFLOW_CLIENT');

/**
 * Dev stub: records intent via logs instead of connecting to Temporal. Replaced
 * by a real client when TEMPORAL_ADDRESS is configured (apps/workflow-service).
 */
@Injectable()
export class StubWorkflowClient implements WorkflowClient {
  constructor(
    private readonly config: AppConfigService,
    private readonly logger: RapLogger,
  ) {}

  get configured(): boolean {
    return this.config.temporal.configured;
  }

  async start(options: WorkflowStartOptions): Promise<{ workflowId: string; runId: string | null }> {
    this.logger.debug(
      `Temporal ${this.configured ? 'start' : 'start (stub, not connected)'}: ${options.workflowType} (${options.workflowId})`,
      'WorkflowClient',
    );
    return { workflowId: options.workflowId, runId: null };
  }

  async signal(workflowId: string, signalName: string): Promise<void> {
    this.logger.debug(`Temporal signal (stub): ${signalName} → ${workflowId}`, 'WorkflowClient');
  }
}
