import { Inject, Injectable } from '@nestjs/common';
import { ResourceNotFoundException } from '@rap/shared';
import { Vendor, VENDOR_REPOSITORY, VendorRepository } from './vendor.entity';
import { VendorFacts } from '../domain/compliance.types';

@Injectable()
export class VendorService {
  constructor(@Inject(VENDOR_REPOSITORY) private readonly repo: VendorRepository) {}

  list(): Promise<Vendor[]> {
    return this.repo.list();
  }

  async findById(id: string): Promise<Vendor | null> {
    return this.repo.findById(id);
  }

  async getOrThrow(id: string): Promise<Vendor> {
    const vendor = await this.repo.findById(id);
    if (!vendor) throw new ResourceNotFoundException('Vendor', id);
    return vendor;
  }

  toFacts(vendor: Vendor | null): VendorFacts | null {
    if (!vendor) return null;
    return {
      ncaSigned: vendor.ncaSigned,
      rateConfirmed: vendor.rateConfirmed,
      isH1BSponsor: vendor.isH1BSponsor,
      h1bVerified: vendor.h1bVerified,
    };
  }
}
