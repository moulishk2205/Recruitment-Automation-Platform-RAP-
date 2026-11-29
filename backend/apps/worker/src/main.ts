import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { RapLogger } from '@rap/logger';
import { WorkerModule } from './worker.module';

/**
 * Worker entrypoint. Runs as a separate long-lived process from the API
 * (package.json `start:worker`). The reminder consumer's interval keeps the
 * event loop alive; shutdown hooks clear it on SIGINT/SIGTERM.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const logger = app.get(RapLogger);
  app.useLogger(logger);
  app.enableShutdownHooks();
  logger.log('RAP worker started — reminder consumer active.', 'Worker');
}

void bootstrap();
