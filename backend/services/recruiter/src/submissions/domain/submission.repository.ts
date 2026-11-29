import { PaginatedResult } from '@rap/shared';
import { Submission } from './submission.entity';

export interface FindSubmissionsOptions {
  page: number;
  pageSize: number;
  status?: string;
  candidateId?: string;
  requirementId?: string;
  recruiterId?: string;
  search?: string;
}

export interface SubmissionRepository {
  create(submission: Submission): Promise<Submission>;
  findById(id: string): Promise<Submission | null>;
  update(id: string, patch: Partial<Submission>): Promise<Submission | null>;
  list(options: FindSubmissionsOptions): Promise<PaginatedResult<Submission>>;
}

export const SUBMISSION_REPOSITORY = Symbol('SUBMISSION_REPOSITORY');
