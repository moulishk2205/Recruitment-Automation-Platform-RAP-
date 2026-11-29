import { PaginatedResult } from '@rap/shared';
import { Offer } from './offer.entity';
import { Placement } from './placement.entity';

export interface FindOffersOptions {
  page: number;
  pageSize: number;
  status?: string;
  candidateId?: string;
  requirementId?: string;
}

export interface FindPlacementsOptions {
  page: number;
  pageSize: number;
  status?: string;
  candidateId?: string;
  recruiterId?: string;
}

export interface OfferRepository {
  create(offer: Offer): Promise<Offer>;
  findById(id: string): Promise<Offer | null>;
  update(id: string, patch: Partial<Offer>): Promise<Offer | null>;
  list(options: FindOffersOptions): Promise<PaginatedResult<Offer>>;
}

export interface PlacementRepository {
  create(placement: Placement): Promise<Placement>;
  findById(id: string): Promise<Placement | null>;
  update(id: string, patch: Partial<Placement>): Promise<Placement | null>;
  list(options: FindPlacementsOptions): Promise<PaginatedResult<Placement>>;
}

export const OFFER_REPOSITORY = Symbol('OFFER_REPOSITORY');
export const PLACEMENT_REPOSITORY = Symbol('PLACEMENT_REPOSITORY');
