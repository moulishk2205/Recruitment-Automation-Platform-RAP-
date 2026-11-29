import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';
import {
  RecruiterProfile,
  RecruiterProfileRepository,
} from './recruiter-profile.entity';

@Injectable()
export class InMemoryRecruiterProfileRepository implements RecruiterProfileRepository {
  private readonly store = new InMemoryStore<RecruiterProfile>();

  async findByUserId(userId: string): Promise<RecruiterProfile | null> {
    return this.store.findOne((p) => p.userId === userId) ?? null;
  }

  async upsert(profile: RecruiterProfile): Promise<RecruiterProfile> {
    const existing = this.store.findOne((p) => p.userId === profile.userId);
    if (existing) {
      return this.store.update(existing.id, { ...profile, id: existing.id })!;
    }
    return this.store.create(profile);
  }
}
