import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';
import { Candidate } from '../domain/candidate.entity';
import {
  CandidateIdentityKeys,
  CandidateRepository,
  FindCandidatesOptions,
} from '../domain/candidate.repository';

@Injectable()
export class InMemoryCandidateRepository implements CandidateRepository {
  private readonly store = new InMemoryStore<Candidate>();

  async create(candidate: Candidate): Promise<Candidate> {
    return this.store.create(candidate);
  }

  async findById(id: string): Promise<Candidate | null> {
    return this.store.findById(id) ?? null;
  }

  async findByEmail(email: string): Promise<Candidate | null> {
    const n = email.trim().toLowerCase();
    return this.store.findOne((c) => c.email.toLowerCase() === n) ?? null;
  }

  async update(id: string, patch: Partial<Candidate>): Promise<Candidate | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async delete(id: string): Promise<boolean> {
    return this.store.delete(id);
  }

  async findManyByIds(ids: string[]): Promise<Candidate[]> {
    const set = new Set(ids);
    return this.store.filter((c) => set.has(c.id));
  }

  async findByRequirement(requirementId: string): Promise<Candidate[]> {
    return this.store.filter((c) => c.requirementId === requirementId);
  }

  async findDuplicateInRequirement(
    requirementId: string,
    keys: CandidateIdentityKeys,
  ): Promise<Candidate | null> {
    const email = keys.email?.trim().toLowerCase();
    const phone = keys.phone?.replace(/\D/g, '');
    const linkedin = keys.linkedin?.trim().toLowerCase();
    const sourceUrls = (keys.sourceUrls ?? []).map((u) => u.trim()).filter(Boolean);
    const sourceIds = keys.sourceIds ?? [];
    return (
      this.store.findOne((c) => {
        if (c.requirementId !== requirementId) return false;
        if (email && c.email.toLowerCase() === email) return true;
        if (phone && c.phone && c.phone.replace(/\D/g, '') === phone) return true;
        if (linkedin && c.linkedin && c.linkedin.toLowerCase() === linkedin) return true;
        // Sourcing identity keys, as the Prisma adapter matches them: the
        // sourceUrl column ignoring case, provenance entries exactly (Json `@>`).
        const provenance = c.provenance ?? [];
        for (const url of sourceUrls) {
          if (c.sourceUrl?.toLowerCase() === url.toLowerCase()) return true;
          if (provenance.some((p) => p.sourceUrl === url)) return true;
        }
        return sourceIds.some((id) =>
          provenance.some(
            (p) => p.source === id.source && p.sourceCandidateId === id.sourceCandidateId,
          ),
        );
      }) ?? null
    );
  }

  async list(options: FindCandidatesOptions): Promise<PaginatedResult<Candidate>> {
    const search = options.search?.toLowerCase();
    const predicate = (c: Candidate): boolean => {
      if (options.requirementId && c.requirementId !== options.requirementId) return false;
      if (options.status && c.status !== options.status) return false;
      if (options.workAuthorization && c.workAuthorization !== options.workAuthorization) return false;
      if (options.source && c.source !== options.source) return false;
      if (options.skill && !c.skills.some((s) => s.toLowerCase() === options.skill!.toLowerCase())) return false;
      if (options.minExperienceYears != null && (c.experienceYears ?? 0) < options.minExperienceYears) return false;
      if (search) {
        const hay = `${c.firstName} ${c.lastName} ${c.email} ${c.headline ?? ''} ${c.skills.join(' ')}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    };
    const dir = options.sortOrder === 'asc' ? 1 : -1;
    const key = options.sortBy ?? 'updatedAt';
    const compare = (a: Candidate, b: Candidate): number => {
      const av = (a as unknown as Record<string, unknown>)[key];
      const bv = (b as unknown as Record<string, unknown>)[key];
      // Missing values sort last in either direction, matching the Prisma adapter.
      if (av == null || bv == null) return av == null ? (bv == null ? 0 : 1) : -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av) < String(bv) ? -dir : String(av) > String(bv) ? dir : 0;
    };
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
