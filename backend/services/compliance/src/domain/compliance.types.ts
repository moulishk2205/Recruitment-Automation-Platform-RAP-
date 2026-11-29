import { ComplianceStatus, TaxTerm, WorkAuthorization } from '@rap/shared';
import { ProfessionalReference } from '@rap/candidate';

export type CheckStatus = 'PASS' | 'FAIL' | 'WARN' | 'NA';

export interface ComplianceCheckItem {
  code: string;
  label: string;
  status: CheckStatus;
  message: string;
  /** A failing blocking check prevents submission (unless overridable). */
  blocking: boolean;
  /** Only enforced for PRIMARY submissions (candidate may still go as backup). */
  primaryOnly?: boolean;
  /** An RM override can clear this check (business rules 11 etc.). */
  overridable?: boolean;
}

export interface ComplianceResult {
  status: ComplianceStatus;
  passed: boolean;
  /** True when the candidate fails as PRIMARY but could be submitted as BACKUP. */
  allowBackupOnly: boolean;
  checks: ComplianceCheckItem[];
  blockingReasons: string[];
}

export interface VendorFacts {
  ncaSigned: boolean;
  rateConfirmed: boolean;
  isH1BSponsor: boolean;
  h1bVerified: boolean;
}

export interface ComplianceFacts {
  now: string;
  /** Submitting as primary (true) or backup (false). */
  primary: boolean;
  taxTerm?: TaxTerm;
  candidate: {
    workAuthorization: WorkAuthorization | null;
    onProject: boolean;
    lastProjectEndDate: string | null;
    references: ProfessionalReference[];
    resumeCleaned: boolean;
    vendorId: string | null;
  };
  requirement: {
    workAuthorizationsAllowed: WorkAuthorization[];
    taxTermsAllowed: TaxTerm[];
  };
  vendor: VendorFacts | null;
  /** Business rule 4 — client interview within ±48h. */
  interviewConflict: boolean;
  /** Business rule 1 — internal DB searched before external sourcing (auditable). */
  internalSearchPerformed: boolean;
}
