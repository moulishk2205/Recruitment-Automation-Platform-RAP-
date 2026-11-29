import { PrismaPipelineRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { InMemoryPipelineRepository } from './adapters/in-memory-pipeline.repository';
import { PIPELINE_REPOSITORY } from './domain/pipeline.repository';
import { PipelineController } from './pipeline.controller';
import { PipelineService } from './pipeline.service';

@Module({
  imports: [CandidateModule, EmployerModule],
  controllers: [PipelineController],
  providers: [
    PipelineService,
    repositoryProvider(PIPELINE_REPOSITORY, InMemoryPipelineRepository, PrismaPipelineRepository),
  ],
  exports: [PipelineService],
})
export class PipelineModule {}
