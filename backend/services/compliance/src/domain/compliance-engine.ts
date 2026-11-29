import { ComplianceStatus, ReferenceLevel, WorkAuthorization } from '@rap/shared';
import { ProfessionalReference } from '@rap/candidate';
import { ComplianceCheckItem, ComplianceFacts, ComplianceResult } from './compliance.types';
import { isWorkAuthEligibleForTaxTerm, RM_APPROVAL_TAX_TERMS } from './tax-term-matrix';

const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'aol.com',
  'icloud.com',
  'protonmail.com',
  'live.com',
  'mail.com',
]);

const MS_PER_WEEK = 7 * 24 * 3600 * 1000;
const MAX_BENCH_WEEKS = 4;

function isOfficialEmail(email: string): boolean {
  const domain = email.split('@')[1]?.toLowerCase();
  return !!domain && !PERSONAL_EMAIL_DOMAINS.has(domain);
}

function validReferences(refs: ProfessionalReference[]): { valid: number; needsAmValidation: number } {
  let valid = 0;
  let needsAmValidation = 0;
  for (const r of refs) {
    const official = isOfficialEmail(r.email) && !!r.name && !!r.company && !!r.title && !!r.phone;
    if (official) valid += 1;
    if ((r.level === ReferenceLevel.DIRECTOR || r.level === ReferenceLevel.MANAGING_DIRECTOR) && !r.amValidated) {
      needsAmValidation += 1;
    }
  }
  return { valid, needsAmValidation };
}

/**
 * Pure compliance rules engine (RAP §6, §7 business rules 1–12; BRD §6.1).
 * Deterministic and dependency-free so every rule is directly unit-testable.
 * The Nest ComplianceService gathers facts and delegates here.
 */
export function evaluateCompliance(facts: ComplianceFacts): ComplianceResult {
  const checks: ComplianceCheckItem[] = [];
  const c = facts.candidate;

  // Rule 1 — internal search first (advisory, auditable, non-blocking).
  checks.push({
    code: 'internal_search_first',
    label: 'Internal database searched before external sourcing',
    status: facts.internalSearchPerformed ? 'PASS' : 'WARN',
    message: facts.internalSearchPerformed
      ? 'Internal search recorded.'
      : 'No internal-search event recorded (advisory).',
    blocking: false,
  });

  // Rule 2 — work authorization must be allowed by the requirement (configurable).
  if (facts.requirement.workAuthorizationsAllowed.length > 0) {
    const allowed = c.workAuthorization
      ? facts.requirement.workAuthorizationsAllowed.includes(c.workAuthorization)
      : false;
    checks.push({
      code: 'work_authorization',
      label: 'Work authorization permitted for this requirement',
      status: allowed ? 'PASS' : 'FAIL',
      message: allowed
        ? `${c.workAuthorization} is permitted.`
        : `${c.workAuthorization ?? 'Unknown'} is not permitted for this requirement.`,
      blocking: true,
    });
  }

  // Rule 3 — >4 weeks out of project cannot be a PRIMARY submission.
  const gapWeeks = gapInWeeks(c.onProject, c.lastProjectEndDate, facts.now);
  const gapViolation = gapWeeks !== null && gapWeeks > MAX_BENCH_WEEKS;
  checks.push({
    code: 'project_gap',
    label: `On bench ≤ ${MAX_BENCH_WEEKS} weeks for primary submission`,
    status: !facts.primary ? 'NA' : gapViolation ? 'FAIL' : 'PASS',
    message: gapViolation
      ? `Candidate has been off-project ~${gapWeeks?.toFixed(1)} weeks (> ${MAX_BENCH_WEEKS}); primary submission blocked — backup only.`
      : 'Bench duration acceptable.',
    blocking: facts.primary && gapViolation,
    primaryOnly: true,
  });

  // Rule 4 — client interview within ±48h cannot be a PRIMARY submission.
  checks.push({
    code: 'interview_conflict',
    label: 'No client interview within ±48h for primary submission',
    status: !facts.primary ? 'NA' : facts.interviewConflict ? 'FAIL' : 'PASS',
    message: facts.interviewConflict
      ? 'Candidate has an interview within ±48h; primary submission blocked — backup only.'
      : 'No conflicting interview window.',
    blocking: facts.primary && facts.interviewConflict,
    primaryOnly: true,
  });

  // Rule 5 — vendor NCA must be signed.
  checks.push({
    code: 'nca_signed',
    label: 'Signed NCA on file from the vendor',
    status: facts.vendor?.ncaSigned ? 'PASS' : 'FAIL',
    message: facts.vendor?.ncaSigned
      ? 'NCA signed.'
      : 'A signed NCA from the vendor is required before submission.',
    blocking: !facts.vendor?.ncaSigned,
  });

  // Rules 6 & 7 — H1B: rate confirmation + verified H1B-holding vendor.
  if (c.workAuthorization === WorkAuthorization.H1B) {
    checks.push({
      code: 'rate_confirmation',
      label: 'Rate confirmation from the H1B-holding vendor',
      status: facts.vendor?.rateConfirmed ? 'PASS' : 'FAIL',
      message: facts.vendor?.rateConfirmed
        ? 'Rate confirmation on file.'
        : 'Rate confirmation from the H1B-holding vendor is required.',
      blocking: !facts.vendor?.rateConfirmed,
    });
    const h1bOk = !!facts.vendor?.isH1BSponsor && !!facts.vendor?.h1bVerified;
    checks.push({
      code: 'h1b_holder_verified',
      label: 'H1B held by a verified submitting vendor',
      status: h1bOk ? 'PASS' : 'FAIL',
      message: h1bOk
        ? 'H1B-holding vendor verified.'
        : 'The submitting vendor must be the verified H1B holder.',
      blocking: !h1bOk,
    });
  }

  // Rule 8 — resume formatting/metadata cleaned.
  checks.push({
    code: 'resume_cleaned',
    label: 'Resume formatted & metadata cleaned',
    status: c.resumeCleaned ? 'PASS' : 'FAIL',
    message: c.resumeCleaned ? 'Resume prepared to standard.' : 'Resume must be cleaned before submission.',
    blocking: !c.resumeCleaned,
  });

  // Rule 9 — two+ professional references with official emails.
  const refs = validReferences(c.references);
  checks.push({
    code: 'references',
    label: 'Two or more professional references (official email)',
    status: refs.valid >= 2 ? 'PASS' : 'FAIL',
    message:
      refs.valid >= 2
        ? `${refs.valid} valid references on file.`
        : `At least 2 references with official emails are required (found ${refs.valid}).`,
    blocking: refs.valid < 2,
  });
  if (refs.needsAmValidation > 0) {
    checks.push({
      code: 'reference_am_validation',
      label: 'Director/MD references validated by Account Manager',
      status: 'WARN',
      message: `${refs.needsAmValidation} Director/MD-level reference(s) require AM validation.`,
      blocking: false,
    });
  }

  // Rules 11 & 12 — tax-term eligibility + 1099 RM approval.
  if (facts.taxTerm) {
    const allowedByReq =
      facts.requirement.taxTermsAllowed.length === 0 ||
      facts.requirement.taxTermsAllowed.includes(facts.taxTerm);
    const eligible = isWorkAuthEligibleForTaxTerm(facts.taxTerm, c.workAuthorization);
    checks.push({
      code: 'tax_term_eligibility',
      label: 'Tax term eligible for work authorization',
      status: allowedByReq && eligible ? 'PASS' : 'FAIL',
      message:
        allowedByReq && eligible
          ? `${facts.taxTerm} eligible for ${c.workAuthorization}.`
          : `${facts.taxTerm} is not eligible for ${c.workAuthorization ?? 'unknown work auth'} (or not allowed by the requirement).`,
      blocking: !(allowedByReq && eligible),
    });
    if (RM_APPROVAL_TAX_TERMS.includes(facts.taxTerm)) {
      checks.push({
        code: 'tax_term_rm_approval',
        label: '1099 requires Resource Manager approval',
        status: 'FAIL',
        message: '1099 engagements require explicit RM approval.',
        blocking: true,
        overridable: true,
      });
    }
  }

  return summarize(checks, facts.primary);
}

function gapInWeeks(onProject: boolean, lastEnd: string | null, now: string): number | null {
  if (onProject || !lastEnd) return null;
  const ms = new Date(now).getTime() - new Date(lastEnd).getTime();
  return ms > 0 ? ms / MS_PER_WEEK : 0;
}

function summarize(checks: ComplianceCheckItem[], primary: boolean): ComplianceResult {
  const blockers = checks.filter((c) => c.status === 'FAIL' && c.blocking);
  const passed = blockers.length === 0;
  const hardBlockers = blockers.filter((b) => !b.primaryOnly);
  const allOverridable = blockers.length > 0 && blockers.every((b) => b.overridable);

  const allowBackupOnly = !passed && primary && hardBlockers.length === 0;

  let status: ComplianceStatus;
  if (passed) status = ComplianceStatus.PASSED;
  else if (allOverridable) status = ComplianceStatus.OVERRIDE_REQUIRED;
  else status = ComplianceStatus.FAILED;

  return {
    status,
    passed,
    allowBackupOnly,
    checks,
    blockingReasons: blockers.map((b) => b.message),
  };
}
