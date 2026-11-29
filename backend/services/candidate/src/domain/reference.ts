import { ReferenceLevel } from '@rap/shared';

/**
 * A professional reference (BRD §6.1 / RAP business rule 9). Two or more are
 * required before submission; personal-email references are rejected and
 * Director/MD-level references require Account-Manager validation.
 */
export interface ProfessionalReference {
  name: string;
  company: string;
  title: string;
  phone: string;
  /** Must be an official/company email — personal domains are rejected. */
  email: string;
  level: ReferenceLevel;
  /** Whether an AM has validated a Director/MD-level reference. */
  amValidated?: boolean;
}
