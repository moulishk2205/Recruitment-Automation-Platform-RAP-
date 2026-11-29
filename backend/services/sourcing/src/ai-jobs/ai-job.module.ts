import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaAiJobRepository, PrismaPromptRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { AiCallbackController } from './ai-callback.controller';
import { AiCallbackService } from './ai-callback.service';
import { CandidateIngestionService } from './candidate-ingestion.service';
import { AiJobController, AiUsageController } from './ai-job.controller';
import { AiJobService } from './ai-job.service';
import {
  AI_JOB_REPOSITORY,
  InMemoryAiJobRepository,
  InMemoryPromptRepository,
  PROMPT_REPOSITORY,
} from './ai-job.entities';

/**
 * AI orchestration (gap analysis §5.9): job model + prompt registry + usage
 * metrics. Dispatches to agents/ via the CrewAI client (packages/integrations);
 * no direct LLM calls here.
 */
@Module({
  imports: [CandidateModule],
  controllers: [AiJobController, AiUsageController, AiCallbackController],
  providers: [
    AiJobService,
    AiCallbackService,
    CandidateIngestionService,
    repositoryProvider(AI_JOB_REPOSITORY, InMemoryAiJobRepository, PrismaAiJobRepository),
    repositoryProvider(PROMPT_REPOSITORY, InMemoryPromptRepository, PrismaPromptRepository),
  ],
  // CandidateIngestionService is shared with recruiter URL imports, so both
  // paths persist candidates through the same mapping and dedupe.
  exports: [AiJobService, AiCallbackService, CandidateIngestionService],
})
export class AiJobModule {}
