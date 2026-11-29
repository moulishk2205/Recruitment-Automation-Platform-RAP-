import { TaxTerm, WorkAuthorization } from '@rap/shared';

/**
 * Tax-term ↔ work-authorization eligibility (BRD §6.1 Tax Term Rules,
 * business rules 11 & 12). Configurable master data; this is the default.
 */
export const TAX_TERM_ELIGIBILITY: Record<TaxTerm, WorkAuthorization[]> = {
  [TaxTerm.TEMP_1099]: [WorkAuthorization.GREEN_CARD, WorkAuthorization.US_CITIZEN, WorkAuthorization.GC_EAD],
  [TaxTerm.C2C]: [WorkAuthorization.GREEN_CARD, WorkAuthorization.US_CITIZEN, WorkAuthorization.H1B],
  [TaxTerm.W2]: [
    WorkAuthorization.GREEN_CARD,
    WorkAuthorization.US_CITIZEN,
    WorkAuthorization.GC_EAD,
    WorkAuthorization.F1_OPT,
  ],
};

/** Tax terms that require explicit RM approval before submission. */
export const RM_APPROVAL_TAX_TERMS: TaxTerm[] = [TaxTerm.TEMP_1099];

export function isWorkAuthEligibleForTaxTerm(
  taxTerm: TaxTerm,
  workAuth: WorkAuthorization | null,
): boolean {
  if (!workAuth) return false;
  return TAX_TERM_ELIGIBILITY[taxTerm]?.includes(workAuth) ?? false;
}
