import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';
import { EmployerProfile } from './employer-profile.entity';

export interface EmployerProfileRepository {
  findByUserId(userId: string): Promise<EmployerProfile | null>;
  upsert(profile: EmployerProfile): Promise<EmployerProfile>;
}

export const EMPLOYER_PROFILE_REPOSITORY = Symbol('EMPLOYER_PROFILE_REPOSITORY');

@Injectable()
export class InMemoryEmployerProfileRepository implements EmployerProfileRepository {
  private readonly store = new InMemoryStore<EmployerProfile>();

  async findByUserId(userId: string): Promise<EmployerProfile | null> {
    return this.store.findOne((p) => p.userId === userId) ?? null;
  }

  async upsert(profile: EmployerProfile): Promise<EmployerProfile> {
    const existing = this.store.findOne((p) => p.userId === profile.userId);
    if (existing) {
      return this.store.update(existing.id, { ...profile, id: existing.id })!;
    }
    return this.store.create(profile);
  }
}
