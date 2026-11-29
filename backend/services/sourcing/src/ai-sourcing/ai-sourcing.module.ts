import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaAISourcingJobRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { AISourcingService } from './ai-sourcing.service';
import {
  AI_SOURCING_JOB_REPOSITORY,
  InMemoryAISourcingJobRepository,
} from './ai-sourcing-job.entity';

/**
 * Per-requirement AI sourcing jobs (recruiter workflow §7–§10, §16).
 * Exposed via the app-level requirement-workspace module (which resolves the
 * requirement context and links sourced candidates).
 */
@Module({
  providers: [
    AISourcingService,
    repositoryProvider(AI_SOURCING_JOB_REPOSITORY, InMemoryAISourcingJobRepository, PrismaAISourcingJobRepository),
  ],
  exports: [AISourcingService],
})
export class AiSourcingModule {}
