import { Module } from '@nestjs/common';
import { AuditModule } from '@rap/admin';
import { ConfigPackageModule } from '@rap/config';
import { IntegrationsModule } from '@rap/integrations';
import { LoggerModule } from '@rap/logger';
import { NotificationsModule } from '@rap/notifications';
import { ReminderConsumer } from './consumers/reminder.consumer';

/**
 * Background-job worker (apps/worker).
 *
 * Hosts durable background-job CONSUMERS only — no HTTP surface, no domain
 * business rules (those live in services/*). Today it runs the reminder
 * consumer (interview T-10m calls + bi-weekly placement follow-ups); more
 * queue consumers register here as they land.
 */
@Module({
  imports: [
    ConfigPackageModule,
    LoggerModule,
    IntegrationsModule,
    AuditModule,
    NotificationsModule,
  ],
  providers: [ReminderConsumer],
})
export class WorkerModule {}
