import { Injectable } from '@nestjs/common';
import { CandidateService } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { TaxTerm } from '@rap/shared';
import { evaluateCompliance } from './domain/compliance-engine';
import { ComplianceResult } from './domain/compliance.types';
import { VendorService } from './vendors/vendor.service';

export interface EvaluateOptions {
  taxTerm?: TaxTerm;
  primary?: boolean;
  interviewConflict?: boolean;
  internalSearchPerformed?: boolean;
}

/**
 * Compliance application service (RAP §5G). Gathers candidate/requirement/vendor
 * facts and delegates to the pure rules engine. Interview-conflict (rule 4) is
 * supplied by the caller (the submission flow) to avoid a dependency cycle with
 * the interview module.
 */
@Injectable()
export class ComplianceService {
  constructor(
    private readonly candidates: CandidateService,
    private readonly requirements: RequirementService,
    private readonly vendors: VendorService,
  ) {}

  async evaluate(
    candidateId: string,
    requirementId: string,
    options: EvaluateOptions = {},
  ): Promise<ComplianceResult> {
    const candidate = await this.candidates.getEntity(candidateId);
    const requirement = await this.requirements.getEntity(requirementId);
    const vendor = candidate.vendorId ? await this.vendors.findById(candidate.vendorId) : null;

    return evaluateCompliance({
      now: new Date().toISOString(),
      primary: options.primary ?? true,
      taxTerm: options.taxTerm,
      candidate: {
        workAuthorization: candidate.workAuthorization,
        onProject: candidate.onProject,
        lastProjectEndDate: candidate.lastProjectEndDate,
        references: candidate.references,
        resumeCleaned: candidate.resumeCleaned,
        vendorId: candidate.vendorId,
      },
      requirement: {
        workAuthorizationsAllowed: requirement.workAuthorizationsAllowed,
        taxTermsAllowed: requirement.taxTermsAllowed,
      },
      vendor: this.vendors.toFacts(vendor),
      interviewConflict: options.interviewConflict ?? false,
      internalSearchPerformed: options.internalSearchPerformed ?? false,
    });
  }
}
