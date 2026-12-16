import { PrismaSubmissionHistoryRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { SubmissionHistoryController } from './submission-history.controller';
import {
  InMemorySubmissionHistoryRepository,
  SUBMISSION_HISTORY_REPOSITORY,
} from './submission-history.entity';
import { RdbAccessService } from './rdb-access.service';
import { SubmissionHistoryService } from './submission-history.service';

/** Management reporting over imported client-submission history. */
@Module({
  controllers: [SubmissionHistoryController],
  providers: [
    SubmissionHistoryService,
    RdbAccessService,
    repositoryProvider(
      SUBMISSION_HISTORY_REPOSITORY,
      InMemorySubmissionHistoryRepository,
      PrismaSubmissionHistoryRepository,
    ),
  ],
  exports: [SubmissionHistoryService],
})
export class SubmissionHistoryModule {}
