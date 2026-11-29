"use client";

import { Badge, StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import type { DataColumn } from "@/components/shared/data-table";
import { CandidateSourceCell } from "@/apps/recruiter/components/candidate-provenance";
import type { Candidate } from "@/lib/api/contracts/recruitment";
import { matchScoreBand, sourceLabel, WORK_AUTH_LABEL } from "@/lib/config/brand";
import { cn } from "@/lib/utils/cn";
import { contactEmail } from "@/lib/utils/contact";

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
