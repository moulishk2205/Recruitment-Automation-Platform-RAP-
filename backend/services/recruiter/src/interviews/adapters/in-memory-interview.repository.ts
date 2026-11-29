import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';
import { Interview } from '../domain/interview.entity';
import { FindInterviewsOptions, InterviewRepository } from '../domain/interview.repository';

@Injectable()
export class InMemoryInterviewRepository implements InterviewRepository {
  private readonly store = new InMemoryStore<Interview>();

  async create(interview: Interview): Promise<Interview> {
    return this.store.create(interview);
  }

  async findById(id: string): Promise<Interview | null> {
    return this.store.findById(id) ?? null;
  }

  async update(id: string, patch: Partial<Interview>): Promise<Interview | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async findByCandidate(candidateId: string): Promise<Interview[]> {
    return this.store.filter((i) => i.candidateId === candidateId);
  }

  async list(options: FindInterviewsOptions): Promise<PaginatedResult<Interview>> {
    const search = options.search?.toLowerCase();
    const now = Date.now();
    const startOfToday = new Date(now);
    startOfToday.setUTCHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setUTCHours(23, 59, 59, 999);
    const predicate = (i: Interview): boolean => {
      if (options.status && i.status !== options.status) return false;
      if (options.candidateId && i.candidateId !== options.candidateId) return false;
      if (options.requirementId && i.requirementId !== options.requirementId) return false;
      if (options.recruiterId && i.recruiterId !== options.recruiterId) return false;
      if (options.mode && i.mode !== options.mode) return false;
      if (options.scope) {
        const at = new Date(i.scheduledAt).getTime();
        if (options.scope === 'upcoming' && at < now) return false;
        if (options.scope === 'past' && at >= now) return false;
        if (options.scope === 'today' && (at < startOfToday.getTime() || at > endOfToday.getTime())) {
          return false;
        }
      }
      if (search) {
        const hay = `${i.candidateName} ${i.requirementTitle} ${i.clientName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    };
    const compare = (a: Interview, b: Interview): number =>
      a.scheduledAt < b.scheduledAt ? 1 : a.scheduledAt > b.scheduledAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
