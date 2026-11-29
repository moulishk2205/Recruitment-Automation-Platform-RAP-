import { FeWorkAuthorization, maskTail, toFeWorkAuthorization } from '@rap/shared';
import { Candidate } from '../domain/candidate.entity';
import { CandidateProvenanceEntry } from '../domain/provenance';
import { ProfessionalReference } from '../domain/reference';

/**
 * Candidate view. Superset of the frontend `candidateSchema` — the FE fields
 * carry FE-compatible values; extra domain fields are ignored by the FE's zod
 * parse. Sensitive fields (references, SSN, vendor) appear only in the
 * sensitive view, gated by candidate:read_sensitive.
 */
export interface CandidateView {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  headline: string | null;
  location: string | null;
  avatarUrl: string | null;
  status: string;
  matchScore: number | null;
  experienceYears: number | null;
  skills: string[];
  workAuthorization: FeWorkAuthorization | null;
  noticePeriodDays: number | null;
  source: string | null;
  updatedAt: string;
  // safe domain extras
  requirementId: string | null;
  linkedin: string | null;
  timeZone: string | null;
  relocation: boolean;
  onProject: boolean;
  lastProjectEndDate: string | null;
  workAuthExpiry: string | null;
  // where/when RAP found the person (public by construction; `[]` when none)
  sourceUrl: string | null;
  sourcedAt: string | null;
  provenance: CandidateProvenanceEntry[];
}

export interface CandidateSensitiveView extends CandidateView {
  references: ProfessionalReference[];
  vendorId: string | null;
  ssnMasked: string | null;
  consentGiven: boolean;
  communicationPreferences: { email: boolean; sms: boolean };
}

export function toCandidateView(c: Candidate): CandidateView {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email,
    phone: c.phone,
    headline: c.headline,
    location: c.location,
    avatarUrl: c.avatarUrl,
    status: c.status,
    matchScore: c.matchScore,
    experienceYears: c.experienceYears,
    skills: c.skills,
    workAuthorization: toFeWorkAuthorization(c.workAuthorization),
    noticePeriodDays: c.noticePeriodDays,
    source: c.source,
    updatedAt: c.updatedAt,
    requirementId: c.requirementId,
    linkedin: c.linkedin,
    timeZone: c.timeZone,
    relocation: c.relocation,
    onProject: c.onProject,
    lastProjectEndDate: c.lastProjectEndDate,
    workAuthExpiry: c.workAuthExpiry,
    sourceUrl: c.sourceUrl ?? null,
    sourcedAt: c.sourcedAt ?? null,
    provenance: c.provenance ?? [],
  };
}

export function toCandidateSensitiveView(c: Candidate): CandidateSensitiveView {
  return {
    ...toCandidateView(c),
    references: c.references,
    vendorId: c.vendorId,
    ssnMasked: c.ssnLast4 ? maskTail(`*****${c.ssnLast4}`, 4) : null,
    consentGiven: c.consentGiven,
    communicationPreferences: c.communicationPreferences,
  };
}
