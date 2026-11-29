import { ComplianceStatus, ReferenceLevel, TaxTerm, WorkAuthorization } from '@rap/shared';
import { evaluateCompliance } from './compliance-engine';
import { ComplianceFacts } from './compliance.types';

const NOW = '2026-07-27T00:00:00.000Z';

const officialRefs = [
  { name: 'Nina Patel', company: 'Acme', title: 'PM', phone: '+1', email: 'nina@acme.com', level: ReferenceLevel.PROJECT_MANAGER },
  { name: 'Omar Reid', company: 'Globex', title: 'Lead', phone: '+1', email: 'omar@globex.com', level: ReferenceLevel.TEAM_LEAD },
];

function baseFacts(overrides: Partial<ComplianceFacts> = {}): ComplianceFacts {
  return {
    now: NOW,
    primary: true,
    taxTerm: TaxTerm.C2C,
    candidate: {
      workAuthorization: WorkAuthorization.H1B,
      onProject: false,
      lastProjectEndDate: '2026-07-20', // 1 week — fine
      references: officialRefs,
      resumeCleaned: true,
      vendorId: 'vend-1',
    },
    requirement: {
      workAuthorizationsAllowed: [WorkAuthorization.H1B, WorkAuthorization.GREEN_CARD],
      taxTermsAllowed: [TaxTerm.C2C, TaxTerm.W2],
    },
    vendor: { ncaSigned: true, rateConfirmed: true, isH1BSponsor: true, h1bVerified: true },
    interviewConflict: false,
    internalSearchPerformed: true,
    ...overrides,
  };
}

describe('Compliance engine (RAP business rules)', () => {
  it('passes a fully compliant primary submission', () => {
    const result = evaluateCompliance(baseFacts());
    expect(result.passed).toBe(true);
    expect(result.status).toBe(ComplianceStatus.PASSED);
  });

  it('rule 3: >4 weeks out of project blocks PRIMARY but allows BACKUP', () => {
    const gap = baseFacts({ candidate: { ...baseFacts().candidate, lastProjectEndDate: '2026-06-01' } });
    const asPrimary = evaluateCompliance(gap);
    expect(asPrimary.passed).toBe(false);
    expect(asPrimary.allowBackupOnly).toBe(true);

    const asBackup = evaluateCompliance({ ...gap, primary: false });
    expect(asBackup.passed).toBe(true);
  });

  it('rule 4: an interview within ±48h blocks PRIMARY but allows BACKUP', () => {
    const conflict = baseFacts({ interviewConflict: true });
    expect(evaluateCompliance(conflict).passed).toBe(false);
    expect(evaluateCompliance(conflict).allowBackupOnly).toBe(true);
    expect(evaluateCompliance({ ...conflict, primary: false }).passed).toBe(true);
  });

  it('rule 5: a missing signed NCA blocks submission (hard block)', () => {
    const noNca = baseFacts({ vendor: { ncaSigned: false, rateConfirmed: true, isH1BSponsor: true, h1bVerified: true } });
    const result = evaluateCompliance(noNca);
    expect(result.passed).toBe(false);
    expect(result.allowBackupOnly).toBe(false);
    expect(result.blockingReasons.join(' ')).toMatch(/NCA/i);
  });

  it('rule 6: missing rate confirmation blocks an H1B submission', () => {
    const noRate = baseFacts({ vendor: { ncaSigned: true, rateConfirmed: false, isH1BSponsor: true, h1bVerified: true } });
    expect(evaluateCompliance(noRate).passed).toBe(false);
    expect(evaluateCompliance(noRate).blockingReasons.join(' ')).toMatch(/rate confirmation/i);
  });

  it('rule 7: an unverified H1B-holding vendor blocks submission', () => {
    const unverified = baseFacts({ vendor: { ncaSigned: true, rateConfirmed: true, isH1BSponsor: true, h1bVerified: false } });
    expect(evaluateCompliance(unverified).passed).toBe(false);
  });

  it('rule 8: an uncleaned resume blocks submission', () => {
    const dirty = baseFacts({ candidate: { ...baseFacts().candidate, resumeCleaned: false } });
    expect(evaluateCompliance(dirty).passed).toBe(false);
  });

  it('rule 9: personal-email references are rejected (need 2 official)', () => {
    const personal = baseFacts({
      candidate: {
        ...baseFacts().candidate,
        references: [
          { name: 'A', company: 'X', title: 'PM', phone: '1', email: 'a@gmail.com', level: ReferenceLevel.PROJECT_MANAGER },
          { name: 'B', company: 'Y', title: 'Lead', phone: '2', email: 'b@yahoo.com', level: ReferenceLevel.TEAM_LEAD },
        ],
      },
    });
    expect(evaluateCompliance(personal).passed).toBe(false);
    expect(evaluateCompliance(personal).blockingReasons.join(' ')).toMatch(/reference/i);
  });

  it('rule 9: fewer than two references blocks submission', () => {
    const one = baseFacts({ candidate: { ...baseFacts().candidate, references: [officialRefs[0]] } });
    expect(evaluateCompliance(one).passed).toBe(false);
  });

  it('rule 2: work authorization not permitted by the requirement blocks submission', () => {
    const wrongAuth = baseFacts({
      candidate: { ...baseFacts().candidate, workAuthorization: WorkAuthorization.F1_OPT },
      requirement: { workAuthorizationsAllowed: [WorkAuthorization.H1B], taxTermsAllowed: [] },
    });
    expect(evaluateCompliance(wrongAuth).passed).toBe(false);
  });

  it('rules 11/12: ineligible tax term for the work authorization blocks submission', () => {
    // 1099 is not eligible for H1B.
    const bad = baseFacts({ taxTerm: TaxTerm.TEMP_1099 });
    expect(evaluateCompliance(bad).passed).toBe(false);
  });

  it('rule 11: 1099 with an eligible work-auth requires RM approval (OVERRIDE_REQUIRED)', () => {
    const gc = baseFacts({
      taxTerm: TaxTerm.TEMP_1099,
      candidate: { ...baseFacts().candidate, workAuthorization: WorkAuthorization.GREEN_CARD, vendorId: null },
      requirement: { workAuthorizationsAllowed: [WorkAuthorization.GREEN_CARD], taxTermsAllowed: [TaxTerm.TEMP_1099] },
      vendor: { ncaSigned: true, rateConfirmed: true, isH1BSponsor: false, h1bVerified: false },
    });
    const result = evaluateCompliance(gc);
    expect(result.passed).toBe(false);
    expect(result.status).toBe(ComplianceStatus.OVERRIDE_REQUIRED);
  });
});
