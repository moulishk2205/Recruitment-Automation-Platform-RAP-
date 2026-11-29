import { PrismaRecruiterProfileRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { EmployerModule } from '@rap/employer';
import { PipelineModule } from '../pipeline/pipeline.module';
import { InMemoryRecruiterProfileRepository } from './in-memory-recruiter-profile.repository';
import { RECRUITER_PROFILE_REPOSITORY } from './recruiter-profile.entity';
import { RecruiterController } from './recruiter.controller';
import { RecruiterService } from './recruiter.service';

@Module({
  imports: [EmployerModule, PipelineModule],
  controllers: [RecruiterController],
  providers: [
    RecruiterService,
    repositoryProvider(RECRUITER_PROFILE_REPOSITORY, InMemoryRecruiterProfileRepository, PrismaRecruiterProfileRepository),
  ],
  exports: [RecruiterService],
})
export class RecruiterProfileModule {}
