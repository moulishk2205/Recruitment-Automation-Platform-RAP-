import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

export type SourcingStatus = 'REQUESTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';

/** A request to source candidates for a requirement (RAP §5F). */
export interface SourcingRequest {
  id: string;
  requirementId: string;
  /** Ordered sources; internal DB is searched first (business rule 1). */
  sources: string[];
  booleanQuery: string | null;
  note: string | null;
  status: SourcingStatus;
  /** Reference to the async AI job, when triggered. */
  aiJobRef: string | null;
  requestedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourcingRepository {
  create(request: SourcingRequest): Promise<SourcingRequest>;
  findById(id: string): Promise<SourcingRequest | null>;
  update(id: string, patch: Partial<SourcingRequest>): Promise<SourcingRequest | null>;
  listByRequirement(requirementId: string): Promise<SourcingRequest[]>;
}

export const SOURCING_REPOSITORY = Symbol('SOURCING_REPOSITORY');

@Injectable()
export class InMemorySourcingRepository implements SourcingRepository {
  private readonly store = new InMemoryStore<SourcingRequest>();

  async create(request: SourcingRequest): Promise<SourcingRequest> {
    return this.store.create(request);
  }
  async findById(id: string): Promise<SourcingRequest | null> {
    return this.store.findById(id) ?? null;
  }
  async update(id: string, patch: Partial<SourcingRequest>): Promise<SourcingRequest | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async listByRequirement(requirementId: string): Promise<SourcingRequest[]> {
    return this.store.filter((r) => r.requirementId === requirementId);
  }
}
