import { FeRequirementStatus, toFeRequirementStatus } from '@rap/shared';
import { Requirement } from '../domain/requirement.entity';

/**
 * Requirement view — superset of the frontend `requirementSchema`. `status` is
 * projected onto the FE vocabulary; `domainStatus` carries the full internal
 * state (ignored by the FE). The end-client name is only included when exposure
 * has been authorised (business rule 10).
 */
export interface RequirementView {
  id: string;
  reference: string;
  title: string;
  clientName: string;
  location: string;
  remote: boolean;
  employmentType: string;
  status: FeRequirementStatus;
  priority: string;
  openings: number;
  submittedCount: number;
  minExperienceYears: number | null;
  skills: string[];
  rateMin: number | null;
  rateMax: number | null;
  currency: string;
  createdAt: string;
  targetCloseDate: string | null;
  ownerName: string | null;
  // domain extras (FE ignores unknown keys)
  domainStatus: string;
  endClientName: string | null;
  assignedRecruiterId: string | null;
  workAuthorizationsAllowed: string[];
  taxTermsAllowed: string[];
  description: string | null;
}

export function toRequirementView(r: Requirement): RequirementView {
  return {
    id: r.id,
    reference: r.reference,
    title: r.title,
    clientName: r.clientName,
    location: r.location,
    remote: r.remote,
    employmentType: r.employmentType,
    status: toFeRequirementStatus(r.status),
    priority: r.priority,
    openings: r.openings,
    submittedCount: r.submittedCount,
    minExperienceYears: r.minExperienceYears,
    skills: r.skills,
    rateMin: r.rateMin,
    rateMax: r.rateMax,
    currency: r.currency,
    createdAt: r.createdAt,
    targetCloseDate: r.targetCloseDate,
    ownerName: r.ownerName,
    domainStatus: r.status,
    endClientName: r.endClientVisible ? r.endClientName : null,
    assignedRecruiterId: r.assignedRecruiterId,
    workAuthorizationsAllowed: r.workAuthorizationsAllowed,
    taxTermsAllowed: r.taxTermsAllowed,
    description: r.description,
  };
}
