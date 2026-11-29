import { EmploymentType, Priority, RequirementStatus, TaxTerm, WorkAuthorization } from '@rap/shared';

/**
 * Job requirement / order (RAP §5D, §9). Requirements flow End Client →
 * Implementation Partner → Prime Vendor → SpairoTech (BRD §7). The end-client
 * identity is hidden from vendors until RM/AM authorises exposure
 * (business rule 10) — `endClientName` is only surfaced when `endClientVisible`.
 */
export interface Requirement {
  id: string;
  reference: string;
  title: string;
  /** The immediate client/vendor shown to recruiters. */
  clientName: string;
  /** The true end client (e.g. Microsoft). Masked until authorised. */
  endClientName: string | null;
  endClientVisible: boolean;

  location: string;
  remote: boolean;
  employmentType: EmploymentType;
  status: RequirementStatus;
  priority: Priority;
  openings: number;
  submittedCount: number;
  minExperienceYears: number | null;
  skills: string[];
  rateMin: number | null;
  rateMax: number | null;
  currency: string;
  description: string | null;

  /** Configurable work-authorization / tax-term rules (business rules 2, 11, 12). */
  workAuthorizationsAllowed: WorkAuthorization[];
  taxTermsAllowed: TaxTerm[];

  employerId: string | null;
  vendorId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  assignedRecruiterId: string | null;

  targetCloseDate: string | null;
  createdAt: string;
  updatedAt: string;
}
