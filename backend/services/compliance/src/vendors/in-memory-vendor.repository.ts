import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';
import { Vendor, VendorRepository } from './vendor.entity';

@Injectable()
export class InMemoryVendorRepository implements VendorRepository {
  private readonly store = new InMemoryStore<Vendor>();

  async findById(id: string): Promise<Vendor | null> {
    return this.store.findById(id) ?? null;
  }

  async list(): Promise<Vendor[]> {
    return this.store.findAll();
  }

  async update(id: string, patch: Partial<Vendor>): Promise<Vendor | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
}
