import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppConfigService } from '@rap/config';
import { RapLogger } from '@rap/logger';
import { WORKFLOW_REGISTRY } from './contracts/workflow-events';
import { WorkflowServiceModule } from './workflow.module';

/**
 * Workflow-service entrypoint. Registers the workflow contracts and (when
 * Temporal is configured) connects a worker. The event/activity contracts are
 * defined in ./contracts; wiring a live Temporal worker to them is the only
 * remaining step and is gated on TEMPORAL_ADDRESS.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkflowServiceModule, {
    bufferLogs: true,
  });
  const logger = app.get(RapLogger);
  app.useLogger(logger);
  const config = app.get(AppConfigService);

  const workflows = Object.entries(WORKFLOW_REGISTRY);
  logger.log(
    `RAP workflow-service started — ${workflows.length} workflow contracts registered; ` +
      `Temporal ${config.temporal.configured ? 'configured' : 'NOT configured (contracts only)'}.`,
    'WorkflowService',
  );
  for (const [name, description] of workflows) {
    logger.debug(`workflow ${name}: ${description}`, 'WorkflowService');
  }

  if (!config.temporal.configured) {
    await app.close();
  }
}

void bootstrap();
