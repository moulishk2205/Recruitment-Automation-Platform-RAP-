/**
 * Employer / client company profile (RAP §5D, §9 EmployerProfile). Owned by an
 * EMPLOYER user; scopes their requirements and dashboard.
 */
export interface EmployerProfile {
  id: string;
  userId: string;
  organizationId: string;
  companyName: string;
  website: string | null;
  industry: string | null;
  location: string | null;
  about: string | null;
  primaryContactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  logoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}
