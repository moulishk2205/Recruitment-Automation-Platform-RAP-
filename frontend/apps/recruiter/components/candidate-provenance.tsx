"use client";

import { format, formatDistanceToNow } from "date-fns";
import { ExternalLink, Info, MapPinned } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/states/empty-state";
import type { Candidate, CandidateSource, ProvenanceMethod } from "@/lib/api/contracts/recruitment";
import { provenanceMethodLabel, sourceLabel } from "@/lib/config/brand";
import { cn } from "@/lib/utils/cn";

/**
 * Where a candidate came from.
 *
 * A sourced candidate is a real person RAP found on a page they published. The
 * recruiter has to be able to see which page, how it was read and when, and to
 * open it — both to judge the profile and to reach out in the place the person
 * chose to be contacted. Everything here renders what the API recorded; when a
 * field is absent it is left out, never filled in.
 */

/** Source as a labelled badge. The label carries the meaning, not a colour. */
export function SourceBadge({
  source,
  className,
}: {
  source: CandidateSource;
  className?: string;
}) {
  return (
    <Badge variant="neutral" className={className}>
      {sourceLabel(source)}
    </Badge>
  );
}

/**
 * Icon-sized link to the page a candidate was found on, for table rows.
 *
 * Rows are clickable and keyboard-operable, so both events stop here: without
 * that a click would open the source *and* navigate the row, and the row's
 * Enter handler would call `preventDefault()` and swallow the link's own
 * activation.
 */
export function SourceLink({ url, source }: { url: string; source: CandidateSource | null }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title="Open original source"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      className={cn(
        "text-muted-foreground hover:text-primary inline-flex size-6 shrink-0 items-center justify-center rounded",
        "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-out)]",
        "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
      )}
    >
      <ExternalLink className="size-3.5" aria-hidden="true" />
      <span className="sr-only">
        Open original source{source ? ` on ${sourceLabel(source)}` : ""} (opens in a new tab)
      </span>
    </a>
  );
}

/** Source column cell: the badge, plus the outbound link when one exists. */
export function CandidateSourceCell({ candidate }: { candidate: Candidate }) {
  if (!candidate.source && !candidate.sourceUrl) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <div className="flex items-center gap-1">
      {candidate.source ? <SourceBadge source={candidate.source} /> : null}
      {candidate.sourceUrl ? (
        <SourceLink url={candidate.sourceUrl} source={candidate.source} />
      ) : null}
    </div>
  );
}

/** One row of the provenance list, whichever shape it was recorded in. */
type SourceRecord = {
  key: string;
  source: CandidateSource;
  sourceUrl: string | null;
  retrievedAt: string | null;
  method: ProvenanceMethod | null;
  evidence: string | null;
};

/**
 * Every contributing source, in the order the API gave them (the first is the
 * primary). Candidates written before provenance existed carry only the flat
 * `source` / `sourceUrl` / `sourcedAt` fields, so those become a single row
 * with no method or evidence rather than an empty card.
 */
function sourceRecords(candidate: Candidate): SourceRecord[] {
  if (candidate.provenance.length > 0) {
    return candidate.provenance.map((entry, index) => ({
      key: `${entry.source}-${entry.sourceCandidateId}-${index}`,
      source: entry.source,
      sourceUrl: entry.sourceUrl,
      retrievedAt: entry.retrievedAt,
      method: entry.method,
      evidence: entry.evidence.trim() || null,
    }));
  }

  if (!candidate.source) return [];

  return [
    {
      key: candidate.source,
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      retrievedAt: candidate.sourcedAt,
      method: null,
      evidence: null,
    },
  ];
}

export function CandidateProvenanceCard({ candidate }: { candidate: Candidate }) {
  const records = sourceRecords(candidate);
  const sourceCount = new Set(records.map((record) => record.source)).size;
  const fromGitHub = records.some((record) => record.source === "GITHUB");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where this candidate came from</CardTitle>
        {sourceCount > 1 ? (
          <CardDescription>
            Found on {sourceCount} sources and merged into one record.
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {records.length === 0 ? (
          <EmptyState
            dense
            icon={MapPinned}
            title="No source recorded"
            description="This candidate was added without a record of where they came from."
          />
        ) : (
          <ul className="divide-border divide-y border-t">
            {records.map((record) => (
              <li key={record.key} className="space-y-1.5 px-5 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <SourceBadge source={record.source} />
                  {record.method ? (
                    <span className="type-caption">{provenanceMethodLabel(record.method)}</span>
                  ) : null}
                </div>

                {record.evidence ? (
                  <p className="text-foreground text-sm break-words">{record.evidence}</p>
                ) : null}

                {record.retrievedAt || record.sourceUrl ? (
                  <p className="type-caption flex flex-wrap items-center gap-x-1.5">
                    {record.retrievedAt ? (
                      <span>
                        Retrieved{" "}
                        <time
                          dateTime={record.retrievedAt}
                          title={format(new Date(record.retrievedAt), "PPpp")}
                        >
                          {formatDistanceToNow(new Date(record.retrievedAt), { addSuffix: true })}
                        </time>
                      </span>
                    ) : null}
                    {record.retrievedAt && record.sourceUrl ? (
                      <span aria-hidden="true">·</span>
                    ) : null}
                    {record.sourceUrl ? (
                      <a
                        href={record.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                          "text-primary inline-flex items-center gap-1 rounded font-medium hover:underline",
                          "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                        )}
                      >
                        View original
                        <span className="sr-only">
                          {" "}
                          on {sourceLabel(record.source)} (opens in a new tab)
                        </span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {/*
          GitHub's Acceptable Use Policies prohibit using information from the
          service for spam, including bulk unsolicited email. RAP has no bulk
          send, but a sourced list invites one, so the constraint is stated
          where the recruiter decides how to make contact.
        */}
        {fromGitHub ? (
          <div
            role="note"
            className="bg-info/10 text-foreground mx-5 mt-1 mb-5 flex items-start gap-2 rounded-lg p-3 text-sm"
          >
            <Info className="text-info mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Contact this person individually. GitHub&apos;s policies forbid using profile details
              for bulk or unsolicited email, so don&apos;t add them to a mass campaign.
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
