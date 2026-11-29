import { PaginatedResult } from '@rap/shared';
import { Requirement } from './requirement.entity';

export interface FindRequirementsOptions {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
  priority?: string;
  assignedRecruiterId?: string;
  employerId?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface RequirementRepository {
  create(requirement: Requirement): Promise<Requirement>;
  findById(id: string): Promise<Requirement | null>;
  /** Resolve by public REQ_ID (`RQ-YY-NNNNNNN`), case-insensitive. */
  findByReference(reference: string): Promise<Requirement | null>;
  update(id: string, patch: Partial<Requirement>): Promise<Requirement | null>;
  list(options: FindRequirementsOptions): Promise<PaginatedResult<Requirement>>;
  countByStatus(): Promise<Record<string, number>>;
  /** Generate the next sequential `RQ-YY-NNNNNNN` reference (server-side only). */
  nextReference(): Promise<string>;
}

export const REQUIREMENT_REPOSITORY = Symbol('REQUIREMENT_REPOSITORY');
