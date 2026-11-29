import { Injectable } from '@nestjs/common';
import { formatReqId, InMemoryStore, PaginatedResult, reqIdSequence } from '@rap/shared';
import { Requirement } from '../domain/requirement.entity';
import { FindRequirementsOptions, RequirementRepository } from '../domain/requirement.repository';

@Injectable()
export class InMemoryRequirementRepository implements RequirementRepository {
  private readonly store = new InMemoryStore<Requirement>();

  async create(requirement: Requirement): Promise<Requirement> {
    return this.store.create(requirement);
  }

  async findById(id: string): Promise<Requirement | null> {
    return this.store.findById(id) ?? null;
  }

  async findByReference(reference: string): Promise<Requirement | null> {
    const wanted = reference.trim().toUpperCase();
    return this.store.findOne((r) => r.reference.toUpperCase() === wanted) ?? null;
  }

  async nextReference(): Promise<string> {
    const year = new Date().getUTCFullYear();
    const yy = year % 100;
    let maxSeq = 0;
    for (const r of this.store.findAll()) {
      const seq = reqIdSequence(r.reference);
      if (seq != null && r.reference.startsWith(`RQ-${String(yy).padStart(2, '0')}-`) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
    return formatReqId(year, maxSeq + 1);
  }

  async update(id: string, patch: Partial<Requirement>): Promise<Requirement | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async list(options: FindRequirementsOptions): Promise<PaginatedResult<Requirement>> {
    const search = options.search?.toLowerCase();
    const predicate = (r: Requirement): boolean => {
      if (options.status && r.status !== options.status) return false;
      if (options.priority && r.priority !== options.priority) return false;
      if (options.assignedRecruiterId && r.assignedRecruiterId !== options.assignedRecruiterId) return false;
      if (options.employerId && r.employerId !== options.employerId) return false;
      if (search) {
        const hay = `${r.title} ${r.reference} ${r.clientName} ${r.skills.join(' ')}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    };
    const dir = options.sortOrder === 'asc' ? 1 : -1;
    const key = options.sortBy ?? 'createdAt';
    const compare = (a: Requirement, b: Requirement): number => {
      const av = String((a as unknown as Record<string, unknown>)[key] ?? '');
      const bv = String((b as unknown as Record<string, unknown>)[key] ?? '');
      return av < bv ? -dir : av > bv ? dir : 0;
    };
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }

  async countByStatus(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const r of this.store.findAll()) {
      counts[r.status] = (counts[r.status] ?? 0) + 1;
    }
    return counts;
  }
}
