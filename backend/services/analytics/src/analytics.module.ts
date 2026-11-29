import { PrismaExportJobRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { AdminModule } from '@rap/admin';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { ExportController } from './exports/export.controller';
import { ExportService } from './exports/export.service';
import { EXPORT_JOB_REPOSITORY, InMemoryExportJobRepository } from './exports/export.entities';

/**
 * Analytics domain (RAP §5H). Composes aggregate read models from the
 * requirement, pipeline (recruiter), and candidate services. Returns aggregate
 * DTOs only — no raw source data ownership. Includes executive analytics
 * (§5.8) and the async export service (§5.10).
 */
@Module({
  imports: [AdminModule, EmployerModule, RecruiterModule, CandidateModule],
  controllers: [AnalyticsController, ExportController],
  providers: [
    AnalyticsService,
    ExportService,
    repositoryProvider(EXPORT_JOB_REPOSITORY, InMemoryExportJobRepository, PrismaExportJobRepository),
  ],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
