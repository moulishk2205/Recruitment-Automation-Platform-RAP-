import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaCandidateRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { InMemoryCandidateRepository } from './adapters/in-memory-candidate.repository';
import { CandidateController } from './candidate.controller';
import { CandidateService } from './candidate.service';
import { CANDIDATE_REPOSITORY } from './domain/candidate.repository';

/**
 * Candidate feature module (RAP §5E). CANDIDATE_REPOSITORY → in-memory dev
 * adapter; swap for the Prisma adapter under PERSISTENCE_DRIVER=prisma.
 * CandidateService is exported for pipeline/compliance/submission consumers.
 */
@Module({
  controllers: [CandidateController],
  providers: [
    CandidateService,
    repositoryProvider(CANDIDATE_REPOSITORY, InMemoryCandidateRepository, PrismaCandidateRepository),
  ],
  /*
   * CANDIDATE_REPOSITORY is exported so the sourcing domain can persist the
   * candidates an AI run produces. The candidate domain still owns the token
   * and chooses its adapter; consumers only get the port.
   */
  exports: [CandidateService, CANDIDATE_REPOSITORY],
})
export class CandidateModule {}
