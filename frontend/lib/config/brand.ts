/**
 * RAP brand constants.
 *
 * Single source of truth for brand strings and the status vocabulary shared by
 * the UI. Colour values live in `styles/globals.css` as CSS custom properties;
 * this module only maps semantic names onto the Tailwind utilities that
 * reference them, so the two never drift.
 */

import type { ResumeInboxSource } from "@/lib/api/contracts/ai";
import {
  isKnownCandidateSource,
  isKnownProvenanceMethod,
  type KnownCandidateSource,
  type KnownProvenanceMethod,
  type WorkAuthorization,
} from "@/lib/api/contracts/recruitment";

export const BRAND = {
  name: "RAP",
  fullName: "Recruitment Automation Platform",
  tagline: "Automate. Accelerate. Acquire the Best.",
  promise: "Technology that empowers people.",
  purpose: "Transforming recruitment into a strategic advantage.",
  vision: "To be the world's most trusted recruitment automation platform.",
} as const;

/** Candidate / submission lifecycle states (brand sheet §07 status colours). */
export const CANDIDATE_STATUS = {
  NEW: "NEW",
  IN_PROGRESS: "IN_PROGRESS",
  SHORTLISTED: "SHORTLISTED",
  REJECTED: "REJECTED",
} as const;

export type CandidateStatus = (typeof CANDIDATE_STATUS)[keyof typeof CANDIDATE_STATUS];

interface StatusPresentation {
  readonly label: string;
  /** Tailwind classes for a subtle badge treatment. */
  readonly badge: string;
  /** Tailwind class for a solid dot / bar indicator. */
  readonly dot: string;
}

export const STATUS_PRESENTATION: Record<CandidateStatus, StatusPresentation> = {
  NEW: {
    label: "New",
    badge: "bg-status-new/10 text-status-new",
    dot: "bg-status-new",
  },
  IN_PROGRESS: {
    label: "In Progress",
    badge: "bg-status-progress/15 text-brand-amber",
    dot: "bg-status-progress",
  },
  SHORTLISTED: {
    label: "Shortlisted",
    badge: "bg-status-shortlisted/10 text-status-shortlisted",
    dot: "bg-status-shortlisted",
  },
  REJECTED: {
    label: "Rejected",
    badge: "bg-status-rejected/10 text-status-rejected",
    dot: "bg-status-rejected",
  },
};

/**
 * Match-score banding used by the AI matching engine readouts.
 * Thresholds mirror the workflow rule "Match > 90% -> notify recruiter".
 */
export function matchScoreBand(score: number): {
  label: string;
  className: string;
} {
  if (score >= 90) return { label: "Excellent", className: "text-success" };
  if (score >= 75) return { label: "Strong", className: "text-primary" };
  if (score >= 60) return { label: "Moderate", className: "text-warning" };
  return { label: "Low", className: "text-muted-foreground" };
}

/**
 * Human labels for the candidate enums.
 *
 * These live here rather than in a view because the candidates table and the
 * candidate detail page both render the same fields. While the detail page
 * owned its own copy, the table showed the raw enum ("CITIZEN", "H1B") and the
 * detail page showed "Citizen" and "Green card" — one candidate described two
 * ways on two screens, which is exactly the drift a shared vocabulary exists
 * to prevent.
 */
export const WORK_AUTH_LABEL: Record<WorkAuthorization, string> = {
  CITIZEN: "Citizen",
  PERMANENT_RESIDENT: "Green card",
  H1B: "H1B",
  H4_EAD: "H4 EAD",
  OPT: "OPT",
  CPT: "CPT",
  TN: "TN",
  OTHER: "Other",
};

export const SOURCE_LABEL: Record<KnownCandidateSource, string> = {
  LINKEDIN: "LinkedIn",
  DICE: "Dice",
  MONSTER: "Monster",
  INTERNAL: "Internal database",
  REFERRAL: "Referral",
  DIRECT: "Direct",
  HACKER_NEWS: "Hacker News",
  GITHUB: "GitHub",
  EMAIL_INBOX: "Email inbox",
  WEB: "Public web page",
};

/** Where a batch of uploaded résumés came from ("Upload resumes"). */
export const RESUME_INBOX_SOURCE_LABEL: Record<ResumeInboxSource, string> = {
  monster: "Monster download",
  dice: "Dice download",
  email: "Email attachment",
  other: "Other",
};

/** How RAP obtained a provenance record. */
export const PROVENANCE_METHOD_LABEL: Record<KnownProvenanceMethod, string> = {
  PUBLIC_PAGE: "Public page",
  OFFICIAL_API: "Official API",
  EMAIL_ATTACHMENT: "Email attachment",
  MANUAL_UPLOAD: "Manual upload",
  INTERNAL_DB: "RAP database",
};

/** "SOME_NEW_SOURCE" -> "Some new source". Readable, and visibly not curated. */
function humaniseIdentifier(value: string): string {
  const words = value.trim().replace(/[_-]+/g, " ").toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

/**
 * Label for any source string.
 *
 * The contract accepts sources the UI has not heard of yet, so indexing
 * `SOURCE_LABEL` directly would render `undefined` for them. Unknown values
 * fall back to a humanised form of the identifier rather than being hidden —
 * where a candidate came from is never something to drop silently.
 */
export function sourceLabel(source: string): string {
  if (isKnownCandidateSource(source)) return SOURCE_LABEL[source];
  return humaniseIdentifier(source) || "Unknown source";
}

/** Label for any provenance method string, with the same fallback. */
export function provenanceMethodLabel(method: string): string {
  if (isKnownProvenanceMethod(method)) return PROVENANCE_METHOD_LABEL[method];
  return humaniseIdentifier(method) || "Unknown method";
}
