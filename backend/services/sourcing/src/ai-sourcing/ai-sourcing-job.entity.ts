import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

export type SourcingJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

/** Live progress steps surfaced by GET /requirements/:reqId/sourcing/status (workflow §16). */
export const SOURCING_STEPS = [
  'Queued',
  'Searching LinkedIn',
  'Searching Dice',
  'Searching Monster',
  'Ranking Profiles',
  'Saving Candidates',
  'Completed',
] as const;
export type SourcingStep = (typeof SOURCING_STEPS)[number];

/**
 * A per-requirement AI sourcing run (recruiter workflow §7–§10, §16).
 * Every run is stored (never overwritten) so a requirement keeps its full
 * sourcing history (§10). Candidates produced are linked to the requirement.
 */
export interface AISourcingJob {
  id: string;
  requirementId: string;
  /** Public REQ_ID for convenience/traceability. */
  reqId: string;
  status: SourcingJobStatus;
  currentStep: SourcingStep;
  dispatched: boolean;
  totalProfilesFound: number;
  profilesProcessed: number;
  candidateIds: string[];
  errorLog: string | null;
  createdBy: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface AISourcingJobRepository {
  create(job: AISourcingJob): Promise<AISourcingJob>;
  update(id: string, patch: Partial<AISourcingJob>): Promise<AISourcingJob | null>;
  findById(id: string): Promise<AISourcingJob | null>;
  /** Most recent run for a requirement. */
  latestForRequirement(requirementId: string): Promise<AISourcingJob | null>;
  /** Full run history for a requirement, newest first. */
  historyForRequirement(requirementId: string): Promise<AISourcingJob[]>;
}

export const AI_SOURCING_JOB_REPOSITORY = Symbol('AI_SOURCING_JOB_REPOSITORY');

@Injectable()
export class InMemoryAISourcingJobRepository implements AISourcingJobRepository {
  private readonly store = new InMemoryStore<AISourcingJob>();

  async create(job: AISourcingJob) {
    return this.store.create(job);
  }
  async update(id: string, patch: Partial<AISourcingJob>) {
    return this.store.update(id, patch) ?? null;
  }
  async findById(id: string) {
    return this.store.findById(id) ?? null;
  }
  async latestForRequirement(requirementId: string) {
    const runs = await this.historyForRequirement(requirementId);
    return runs[0] ?? null;
  }
  async historyForRequirement(requirementId: string) {
    return this.store
      .filter((j) => j.requirementId === requirementId)
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
  }
}
