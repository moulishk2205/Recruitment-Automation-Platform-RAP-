import { Inject, Injectable } from '@nestjs/common';
import {
  SUBMISSION_HISTORY_REPOSITORY,
  SubmissionHistoryRepository,
  SubmissionHistoryResult,
} from './submission-history.entity';

/** Read model over imported client-submission history (management reporting). */
@Injectable()
export class SubmissionHistoryService {
  constructor(
    @Inject(SUBMISSION_HISTORY_REPOSITORY) private readonly repo: SubmissionHistoryRepository,
  ) {}

  /**
   * Every record, newest first. The data set is a few thousand rows at most, so
   * the management screen slices it by month, client, location and so on in the
   * browser instead of making a round trip per dropdown change.
   */
  all(): Promise<SubmissionHistoryResult> {
    return this.repo.all();
  }
}
