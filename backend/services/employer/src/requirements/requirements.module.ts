import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaRequirementRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { InMemoryRequirementRepository } from './adapters/in-memory-requirement.repository';
import { REQUIREMENT_REPOSITORY } from './domain/requirement.repository';
import { RequirementController } from './requirement.controller';
import { RequirementService } from './requirement.service';

/**
 * Requirements feature (RAP §5D). REQUIREMENT_REPOSITORY → in-memory dev adapter;
 * swap for the Prisma adapter under PERSISTENCE_DRIVER=prisma. RequirementService
 * is exported for recruiter/pipeline/submission/analytics consumers.
 */
@Module({
  controllers: [RequirementController],
  providers: [
    RequirementService,
    repositoryProvider(REQUIREMENT_REPOSITORY, InMemoryRequirementRepository, PrismaRequirementRepository),
  ],
  exports: [RequirementService],
})
export class RequirementsModule {}
