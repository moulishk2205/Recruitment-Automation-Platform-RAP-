/**
 * Vendor / prime-vendor (RAP §9). Holds the compliance facts the submission
 * rules depend on: signed NCA (rule 5), rate confirmation (rule 6), and verified
 * H1B sponsorship (rule 7).
 */
export interface Vendor {
  id: string;
  name: string;
  ncaSigned: boolean;
  ncaSignedAt: string | null;
  rateConfirmed: boolean;
  rateConfirmedAt: string | null;
  isH1BSponsor: boolean;
  h1bVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VendorRepository {
  findById(id: string): Promise<Vendor | null>;
  list(): Promise<Vendor[]>;
  update(id: string, patch: Partial<Vendor>): Promise<Vendor | null>;
}

export const VENDOR_REPOSITORY = Symbol('VENDOR_REPOSITORY');
