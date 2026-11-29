import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';
import { Submission } from '../domain/submission.entity';
import { FindSubmissionsOptions, SubmissionRepository } from '../domain/submission.repository';

@Injectable()
export class InMemorySubmissionRepository implements SubmissionRepository {
  private readonly store = new InMemoryStore<Submission>();

  async create(submission: Submission): Promise<Submission> {
    return this.store.create(submission);
  }

  async findById(id: string): Promise<Submission | null> {
    return this.store.findById(id) ?? null;
  }

  async update(id: string, patch: Partial<Submission>): Promise<Submission | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async list(options: FindSubmissionsOptions): Promise<PaginatedResult<Submission>> {
    const search = options.search?.toLowerCase();
    const predicate = (s: Submission): boolean => {
      if (options.status && s.status !== options.status) return false;
      if (options.candidateId && s.candidateId !== options.candidateId) return false;
      if (options.requirementId && s.requirementId !== options.requirementId) return false;
      if (options.recruiterId && s.recruiterId !== options.recruiterId) return false;
      if (search) {
        const hay = `${s.candidateName} ${s.requirementTitle} ${s.clientName} ${s.reference}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    };
    const compare = (a: Submission, b: Submission): number =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
