import { Module } from '@nestjs/common';
import { ConfigPackageModule } from '@rap/config';
import { LoggerModule } from '@rap/logger';

/**
 * Temporal workflow-service host (apps/workflow-service).
 *
 * Contains Temporal client/worker/activity ADAPTERS only — it invokes
 * application-service activities and must not embed persistence or business
 * rules. Workflow definitions and activity wiring land in Phase 6. Boots as a
 * placeholder application context today.
 */
@Module({
  imports: [ConfigPackageModule, LoggerModule],
})
export class WorkflowServiceModule {}
