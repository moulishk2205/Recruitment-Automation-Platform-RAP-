import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';
import { Offer } from '../domain/offer.entity';
import { Placement } from '../domain/placement.entity';
import {
  FindOffersOptions,
  FindPlacementsOptions,
  OfferRepository,
  PlacementRepository,
} from '../domain/placements.repository';

@Injectable()
export class InMemoryOfferRepository implements OfferRepository {
  private readonly store = new InMemoryStore<Offer>();

  async create(offer: Offer): Promise<Offer> {
    return this.store.create(offer);
  }
  async findById(id: string): Promise<Offer | null> {
    return this.store.findById(id) ?? null;
  }
  async update(id: string, patch: Partial<Offer>): Promise<Offer | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async list(options: FindOffersOptions): Promise<PaginatedResult<Offer>> {
    const predicate = (o: Offer): boolean => {
      if (options.status && o.status !== options.status) return false;
      if (options.candidateId && o.candidateId !== options.candidateId) return false;
      if (options.requirementId && o.requirementId !== options.requirementId) return false;
      return true;
    };
    const compare = (a: Offer, b: Offer): number =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}

@Injectable()
export class InMemoryPlacementRepository implements PlacementRepository {
  private readonly store = new InMemoryStore<Placement>();

  async create(placement: Placement): Promise<Placement> {
    return this.store.create(placement);
  }
  async findById(id: string): Promise<Placement | null> {
    return this.store.findById(id) ?? null;
  }
  async update(id: string, patch: Partial<Placement>): Promise<Placement | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async list(options: FindPlacementsOptions): Promise<PaginatedResult<Placement>> {
    const predicate = (p: Placement): boolean => {
      if (options.status && p.status !== options.status) return false;
      if (options.candidateId && p.candidateId !== options.candidateId) return false;
      if (options.recruiterId && p.recruiterId !== options.recruiterId) return false;
      return true;
    };
    const compare = (a: Placement, b: Placement): number =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
