"use client";

import { Badge, StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import type { DataColumn } from "@/components/shared/data-table";
import { CandidateSourceCell } from "@/apps/recruiter/components/candidate-provenance";
import type { Candidate, Requirement } from "@/lib/api/contracts/recruitment";
import { matchScoreBand, sourceLabel, WORK_AUTH_LABEL } from "@/lib/config/brand";
import { cn } from "@/lib/utils/cn";
import { contactEmail } from "@/lib/utils/contact";
import { assessFit, coverage } from "@/lib/utils/fit";
import {
  ExperienceCell,
  FitCell,
  LocationCell,
} from "@/apps/recruiter/components/fit-checks";

/**
 * The canonical candidate presentation.
 *
 * A recruiter can reach candidates two ways — the global Candidates list, and a
 * requirement's own candidate list — and until this module existed each screen
 * built its own table. They had drifted: the global list rendered friendly work
 * authorisation labels and a sortable, selectable table, while the requirement
 * list rendered the raw `PERMANENT_RESIDENT` enum with no sorting and no way to
 * open the candidate. Same person, same data, two different products.
 *
 * Everything a candidate row looks like now lives here. Views choose which
 * columns to show and what a row click does; they do not restyle a candidate.
 */

/**
 * Match score.
 *
 * `null` is "the matching engine has not run", which is not zero. Rendering it
 * as 0% would assert that a candidate matched nothing — a claim the system has
 * not made.
 */
export function MatchScore({ score }: { score: number | null }) {
  if (score === null) {
    return <span className="type-caption">Not scored</span>;
  }

  const band = matchScoreBand(score);

  return (
    <div className="flex items-center justify-end gap-2.5">
      <span className={cn("text-xs font-semibold tabular-nums", band.className)}>{score}%</span>
      <div
        className="bg-muted h-1.5 w-14 shrink-0 overflow-hidden rounded-[var(--radius-pill)]"
        role="img"
        aria-label={`${band.label} match, ${score} percent`}
      >
        <div
          className="bg-primary h-full rounded-[var(--radius-pill)]"
          style={{ width: `${score}%` }}
        />
      </div>
    </div>
  );
}

/** Every column a candidate table can show, keyed for selective use. */
export const candidateColumns = {
  identity: {
    id: "candidate",
    header: "Candidate",
    sortValue: (row) => `${row.lastName} ${row.firstName}`,
    cell: (row) => (
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={`${row.firstName} ${row.lastName}`} src={row.avatarUrl} size="md" />
        <div className="min-w-0">
          <p className="text-foreground truncate font-medium">
            {row.firstName} {row.lastName}
          </p>
          <p className="text-muted-foreground truncate text-xs">{row.headline ?? contactEmail(row.email) ?? "No public email"}</p>
        </div>
      </div>
    ),
  },

  match: {
    id: "match",
    header: "AI match",
    numeric: true,
    sortValue: (row) => row.matchScore,
    cell: (row) => <MatchScore score={row.matchScore} />,
  },

  experience: {
    id: "experience",
    header: "Experience",
    hideOnMobile: true,
    numeric: true,
    sortValue: (row) => row.experienceYears,
    cell: (row) => (
      <span className="text-muted-foreground">
        {row.experienceYears !== null ? `${row.experienceYears} yrs` : "—"}
      </span>
    ),
  },

  location: {
    id: "location",
    header: "Location",
    hideOnMobile: true,
    sortValue: (row) => row.location,
    cell: (row) => <span className="text-muted-foreground">{row.location ?? "—"}</span>,
  },

  // Reads the shared label map. The requirement list previously printed the raw
  // enum here, so the same candidate was "Permanent resident" on one screen and
  // "PERMANENT_RESIDENT" on another.
  workAuth: {
    id: "authorization",
    header: "Work auth",
    hideOnMobile: true,
    sortValue: (row) => row.workAuthorization,
    cell: (row) =>
      row.workAuthorization ? (
        <Badge variant="neutral">{WORK_AUTH_LABEL[row.workAuthorization]}</Badge>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },

  // Where the candidate was found, with a link back to the exact page when
  // the source has one (an HN comment, a GitHub profile). Files from the
  // résumé inbox have no URL, so they show the badge alone.
  source: {
    id: "source",
    header: "Source",
    hideOnMobile: true,
    sortValue: (row) => (row.source ? sourceLabel(row.source) : null),
    cell: (row) => <CandidateSourceCell candidate={row} />,
  },

  status: {
    id: "status",
    header: "Status",
    sortValue: (row) => row.status,
    cell: (row) => <StatusBadge status={row.status} />,
  },
} satisfies Record<string, DataColumn<Candidate>>;

/**
 * Column order follows how a recruiter triages, not the shape of the DTO: who
 * it is, how well they match, then the facts that disqualify, where they were
 * found, then where they already sit in the process.
 *
 * Inside a requirement the location and work-authorisation columns matter less
 * — the requirement already constrains both — so that view passes a shorter
 * set rather than a differently-styled table.
 */
export const CANDIDATE_COLUMNS: readonly DataColumn<Candidate>[] = [
  candidateColumns.identity,
  candidateColumns.match,
  candidateColumns.experience,
  candidateColumns.location,
  candidateColumns.workAuth,
  candidateColumns.source,
  candidateColumns.status,
];

export const REQUIREMENT_CANDIDATE_COLUMNS: readonly DataColumn<Candidate>[] = [
  candidateColumns.identity,
  candidateColumns.match,
  candidateColumns.experience,
  candidateColumns.workAuth,
  candidateColumns.source,
  candidateColumns.status,
];

/* ===========================================================================
 * Requirement shortlist.
 *
 * Inside a requirement every candidate can be held against the same asks, so
 * the shortlist trades the generic columns for fit checks (see fit-checks.tsx).
 * The talent pool keeps CANDIDATE_COLUMNS: it spans requirements, so there is
 * no single requirement to check a person against.
 * =========================================================================== */

/**
 * The line under a candidate's name. Fifteen rows of "No public email" told
 * the recruiter nothing; the platform handle the person was found under
 * (a GitHub login, an HN username) is how they will look them up next.
 */
export function candidateSecondaryLine(row: Candidate): string {
  if (row.headline) return row.headline;
  const email = contactEmail(row.email);
  if (email) return email;
  const first = row.provenance[0];
  if (first && (first.source === "GITHUB" || first.source === "HACKER_NEWS")) {
    return `@${first.sourceCandidateId} on ${sourceLabel(first.source)}`;
  }
  return "No public email";
}

/** Match score with its band in words, so the number never stands alone. */
function MatchCell({ score }: { score: number | null }) {
  if (score === null) return <span className="type-caption">Not scored</span>;
  const band = matchScoreBand(score);
  return (
    <div className="text-right">
      <p className="text-foreground text-sm font-semibold tabular-nums">{score}%</p>
      <p className={cn("mt-0.5 text-xs", band.className)}>{band.label}</p>
    </div>
  );
}

/** Band ids for grouping a shortlist; thresholds come from matchScoreBand. */
export const MATCH_BANDS = [
  { id: "Excellent", label: "Excellent match" },
  { id: "Strong", label: "Strong match" },
  { id: "Moderate", label: "Moderate match" },
  { id: "Low", label: "Low match" },
  { id: "Unscored", label: "Not scored yet" },
] as const;

export function matchBandOf(row: Candidate): string {
  return row.matchScore === null ? "Unscored" : matchScoreBand(row.matchScore).label;
}

/**
 * Columns for one requirement's shortlist.
 *
 * Experience and work authorisation appear only when at least one candidate
 * has the fact; otherwise the table says once, in its footer, that the fact
 * was not found for anyone. See `coverage()`.
 */
export function requirementShortlistColumns(
  requirement: Requirement,
  rows: readonly Candidate[],
): DataColumn<Candidate>[] {
  const have = coverage(rows);

  const columns: DataColumn<Candidate>[] = [
    {
      id: "candidate",
      header: "Candidate",
      sortValue: (row) => `${row.lastName} ${row.firstName}`,
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={`${row.firstName} ${row.lastName}`} src={row.avatarUrl} size="md" />
          <div className="min-w-0">
            <p className="text-foreground truncate font-medium">
              {row.firstName} {row.lastName}
            </p>
            <p className="text-muted-foreground truncate text-xs">{candidateSecondaryLine(row)}</p>
          </div>
        </div>
      ),
    },
    {
      id: "match",
      header: "AI match",
      numeric: true,
      className: "w-24",
      sortValue: (row) => row.matchScore,
      cell: (row) => <MatchCell score={row.matchScore} />,
    },
    {
      id: "fit",
      header: "Required skills",
      sortValue: (row) => assessFit(row, requirement).skills.listed.length,
      cell: (row) => <FitCell fit={assessFit(row, requirement)} />,
    },
  ];

  if (have.experience > 0) {
    columns.push({
      id: "experience",
      header: "Experience",
      hideOnMobile: true,
      numeric: true,
      sortValue: (row) => row.experienceYears,
      cell: (row) => <ExperienceCell fit={assessFit(row, requirement)} />,
    });
  }

  columns.push({
    id: "location",
    header: "Location",
    hideOnMobile: true,
    sortValue: (row) => row.location,
    cell: (row) => <LocationCell fit={assessFit(row, requirement)} />,
  });

  if (have.workAuthorization > 0) columns.push(candidateColumns.workAuth);
  columns.push(candidateColumns.source, candidateColumns.status);
  return columns;
}

/** One line for the table footer naming facts no candidate has. */
export function missingFactsNote(rows: readonly Candidate[]): string | null {
  const have = coverage(rows);
  if (have.total === 0) return null;
  const missing = [
    have.experience === 0 ? "experience" : null,
    have.workAuthorization === 0 ? "work authorization" : null,
  ].filter(Boolean);
  if (missing.length === 0) return null;
  const facts = missing.join(" or ");
  return `No ${facts} found for any of these ${have.total} candidates. Check their profiles or ask.`;
}
