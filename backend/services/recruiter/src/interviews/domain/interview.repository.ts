import { PaginatedResult } from '@rap/shared';
import { Interview } from './interview.entity';

export interface FindInterviewsOptions {
  page: number;
  pageSize: number;
  status?: string;
  candidateId?: string;
  requirementId?: string;
  recruiterId?: string;
  search?: string;
  /** D2: time scope, distinct from the interview `status` state enum. */
  scope?: 'upcoming' | 'today' | 'past';
  mode?: string;
}

export interface InterviewRepository {
  create(interview: Interview): Promise<Interview>;
  findById(id: string): Promise<Interview | null>;
  update(id: string, patch: Partial<Interview>): Promise<Interview | null>;
  list(options: FindInterviewsOptions): Promise<PaginatedResult<Interview>>;
  findByCandidate(candidateId: string): Promise<Interview[]>;
}

export const INTERVIEW_REPOSITORY = Symbol('INTERVIEW_REPOSITORY');
