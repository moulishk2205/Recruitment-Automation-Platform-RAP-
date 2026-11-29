import { PrismaInterviewRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { InMemoryInterviewRepository } from './adapters/in-memory-interview.repository';
import { INTERVIEW_REPOSITORY } from './domain/interview.repository';
import { InterviewController } from './interview.controller';
import { InterviewService } from './interview.service';

@Module({
  imports: [CandidateModule, EmployerModule],
  controllers: [InterviewController],
  providers: [
    InterviewService,
    repositoryProvider(INTERVIEW_REPOSITORY, InMemoryInterviewRepository, PrismaInterviewRepository),
  ],
  exports: [InterviewService],
})
export class InterviewModule {}
