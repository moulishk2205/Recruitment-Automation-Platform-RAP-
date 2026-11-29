import { PrismaSourcingRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { AiJobModule } from './ai-jobs/ai-job.module';
import { AiSourcingRunService } from './ai-sourcing-run.service';
import { CandidateImportService } from './candidate-import/candidate-import.service';
import { SOURCING_REPOSITORY, InMemorySourcingRepository } from './domain/sourcing-request.entity';
import { RecruiterIntelligenceController } from './recruiter-intelligence.controller';
import { RecruiterIntelligenceService } from './recruiter-intelligence.service';
import { SourcingController } from './sourcing.controller';
import { SourcingService } from './sourcing.service';
import { TalentPoolController } from './talent-pool/talent-pool.controller';
import { TalentPoolService } from './talent-pool/talent-pool.service';

/**
 * Sourcing domain (RAP §5F). Uses the global AiServiceClient for boolean/match
 * and the requirement service for context. No scraping/browser automation:
 * recruiter URL imports are fetched by the agents service under its
 * polite-access rules, never by the backend.
 */
@Module({
  imports: [EmployerModule, CandidateModule, AiJobModule],
  controllers: [SourcingController, RecruiterIntelligenceController, TalentPoolController],
  providers: [
    SourcingService,
    AiSourcingRunService,
    CandidateImportService,
    RecruiterIntelligenceService,
    TalentPoolService,
    repositoryProvider(SOURCING_REPOSITORY, InMemorySourcingRepository, PrismaSourcingRepository),
  ],
  exports: [
    SourcingService,
    AiSourcingRunService,
    CandidateImportService,
    RecruiterIntelligenceService,
  ],
})
export class SourcingModule {}
