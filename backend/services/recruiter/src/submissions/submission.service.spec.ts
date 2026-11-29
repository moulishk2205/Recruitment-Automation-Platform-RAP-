import {
  ComplianceFailedException,
  ForbiddenActionException,
  Role,
  SubmissionStatus,
  TaxTerm,
} from '@rap/shared';
import { Submission } from './domain/submission.entity';
import { SubmissionService } from './submission.service';

function submissionAt(status: SubmissionStatus): Submission {
  return {
    id: 'sub-x',
    reference: 'SUB-2026-9999',
    candidateId: 'cand-1',
    candidateName: 'Arjun Rao',
    requirementId: 'req-1',
    requirementTitle: 'Senior Java Developer',
    clientName: 'HCL',
    recruiterId: 'usr-recruiter',
    recruiterName: 'Riya',
    status,
    primary: true,
    taxTerm: TaxTerm.C2C,
    submittedRate: 72,
    currency: 'USD',
    pipelineEntryId: null,
    compliance: null,
    rmDecisionById: null,
    rmNotes: null,
    amSubmittedById: null,
    timeline: [],
    createdAt: 't',
    updatedAt: 't',
  };
}

function build(status: SubmissionStatus, compliancePassed = true) {
  let current = submissionAt(status);
  const repo = {
    create: jest.fn(),
    findById: jest.fn(async () => current),
    update: jest.fn(async (_id: string, patch: Partial<Submission>) => {
      current = { ...current, ...patch };
      return current;
    }),
    list: jest.fn(),
  };
  const candidates = { getEntity: jest.fn(async () => ({ id: 'cand-1', firstName: 'Arjun', lastName: 'Rao' })) };
  const requirements = {
    getEntity: jest.fn(async () => ({ id: 'req-1', title: 'Senior Java Developer', clientName: 'HCL' })),
    incrementSubmittedCount: jest.fn(async () => undefined),
  };
  const compliance = {
    evaluate: jest.fn(async () => ({
      status: compliancePassed ? 'PASSED' : 'FAILED',
      passed: compliancePassed,
      allowBackupOnly: false,
      checks: [],
      blockingReasons: compliancePassed ? [] : ['A signed NCA from the vendor is required.'],
    })),
  };
  const interviews = { hasConflict: jest.fn(async () => false) };
  const audit = { record: jest.fn(async () => undefined) };

  const service = new SubmissionService(
    repo as never,
    candidates as never,
    requirements as never,
    compliance as never,
    interviews as never,
    audit as never,
  );
  return { service, repo, audit, get current() { return current; } };
}

const recruiter = { id: 'usr-recruiter', roles: [Role.RECRUITER] };
const rm = { id: 'usr-rm', roles: [Role.RESOURCE_MANAGER] };
const am = { id: 'usr-am', roles: [Role.ACCOUNT_MANAGER] };

describe('SubmissionService workflow rules', () => {
  it('blocks submit-to-RM when compliance fails (rules 3–12)', async () => {
    const { service } = build(SubmissionStatus.COMPLIANCE_REVIEW, false);
    await expect(service.submitToRM('sub-x', recruiter)).rejects.toBeInstanceOf(ComplianceFailedException);
  });

  it('advances to PENDING_RM_APPROVAL when compliance passes', async () => {
    const ctx = build(SubmissionStatus.COMPLIANCE_REVIEW, true);
    const view = await ctx.service.submitToRM('sub-x', recruiter);
    expect(view.domainStatus).toBe(SubmissionStatus.PENDING_RM_APPROVAL);
  });

  it('rule 15: an Account Manager cannot submit to RM', async () => {
    const { service } = build(SubmissionStatus.COMPLIANCE_REVIEW, true);
    await expect(service.submitToRM('sub-x', am)).rejects.toBeInstanceOf(ForbiddenActionException);
  });

  it('rule 14: only an RM may approve — a recruiter cannot', async () => {
    const { service } = build(SubmissionStatus.PENDING_RM_APPROVAL, true);
    await expect(service.rmApprove('sub-x', undefined, recruiter)).rejects.toBeInstanceOf(ForbiddenActionException);
  });

  it('rule 14: an RM approves a pending submission', async () => {
    const { service, audit } = build(SubmissionStatus.PENDING_RM_APPROVAL, true);
    const view = await service.rmApprove('sub-x', 'looks good', rm);
    expect(view.domainStatus).toBe(SubmissionStatus.RM_APPROVED);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'SUBMISSION_APPROVED' }));
  });

  it('rule 14: an AM submits the RM-approved candidate to the client', async () => {
    const { service, audit } = build(SubmissionStatus.RM_APPROVED, true);
    const view = await service.amSubmitToClient('sub-x', am);
    expect(view.domainStatus).toBe(SubmissionStatus.CLIENT_SUBMITTED);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'SUBMISSION_CLIENT_SUBMITTED' }));
  });

  it('a recruiter cannot perform the AM client submission', async () => {
    const { service } = build(SubmissionStatus.RM_APPROVED, true);
    await expect(service.amSubmitToClient('sub-x', recruiter)).rejects.toBeInstanceOf(ForbiddenActionException);
  });
});
