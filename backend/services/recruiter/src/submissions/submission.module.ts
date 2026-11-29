import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaSubmissionRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { ComplianceModule } from '@rap/compliance';
import { EmployerModule } from '@rap/employer';
import { InterviewModule } from '../interviews/interview.module';
import { InMemorySubmissionRepository } from './adapters/in-memory-submission.repository';
import { SUBMISSION_REPOSITORY } from './domain/submission.repository';
import { SubmissionController } from './submission.controller';
import { SubmissionService } from './submission.service';

/**
 * Submission workflow module (RAP §5C, §6, §7). Composes candidate, requirement,
 * compliance, and interview services to enforce the RM/AM approval chain and the
 * compliance gate.
 */
@Module({
  imports: [CandidateModule, EmployerModule, ComplianceModule, InterviewModule],
  controllers: [SubmissionController],
  providers: [
    SubmissionService,
    repositoryProvider(SUBMISSION_REPOSITORY, InMemorySubmissionRepository, PrismaSubmissionRepository),
  ],
  exports: [SubmissionService],
})
export class SubmissionModule {}
