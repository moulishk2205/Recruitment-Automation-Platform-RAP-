import { PaginatedResult } from '@rap/shared';
import { Candidate } from './candidate.entity';

export interface FindCandidatesOptions {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
  workAuthorization?: string;
  source?: string;
  skill?: string;
  minExperienceYears?: number;
  /** Scope to a single requirement (recruiter workflow v2). */
  requirementId?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/**
 * Strong identifiers for dedup within a requirement. Any one match is the same
 * person; name is deliberately never a key.
 */
export interface CandidateIdentityKeys {
  email?: string | null;
  phone?: string | null;
  linkedin?: string | null;
  /** Each matches the `sourceUrl` column or any provenance entry's `sourceUrl`. */
  sourceUrls?: string[];
  /** Matches a provenance entry with the same `source` + `sourceCandidateId`. */
  sourceIds?: Array<{ source: string; sourceCandidateId: string }>;
}

export interface CandidateRepository {
  create(candidate: Candidate): Promise<Candidate>;
  findById(id: string): Promise<Candidate | null>;
  findByEmail(email: string): Promise<Candidate | null>;
  update(id: string, patch: Partial<Candidate>): Promise<Candidate | null>;
  delete(id: string): Promise<boolean>;
  list(options: FindCandidatesOptions): Promise<PaginatedResult<Candidate>>;
  /** Cheap fan-in for matching/dedup requests. */
  findManyByIds(ids: string[]): Promise<Candidate[]>;
  /** All candidates scoped to a requirement (recruiter workflow v2). */
  findByRequirement(requirementId: string): Promise<Candidate[]>;
  /**
   * Dedup within a requirement by email / phone / linkedin, plus the sourcing
   * identity keys `sourceUrl` and `(source, sourceCandidateId)` (business rule
   * §11). Returns the existing row if the person is already in that requirement.
   */
  findDuplicateInRequirement(
    requirementId: string,
    keys: CandidateIdentityKeys,
  ): Promise<Candidate | null>;
}

export const CANDIDATE_REPOSITORY = Symbol('CANDIDATE_REPOSITORY');
