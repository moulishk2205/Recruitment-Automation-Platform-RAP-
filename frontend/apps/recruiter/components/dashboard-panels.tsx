"use client";

import { formatDistanceToNow } from "date-fns";
import {
  Bot,
  CalendarClock,
  FileText,
  Handshake,
  ListChecks,
  UserPlus,
  Briefcase,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { STATUS_PRESENTATION } from "@/lib/config/brand";
import type {
  ActivityEntry,
  FunnelStage,
  PipelineDistribution,
} from "@/lib/api/contracts/dashboard";

/**
 * Dashboard data panels.
 *
 * These replace three placeholders that rendered `{data.funnel.length} stages`
 * — the contract was agreed and the query was wired, but nothing drew the
 * result, so a connected backend would have produced "6 stages" and no funnel.
 *
 * Everything here renders values that arrive from the API. Nothing is
 * generated, padded, or defaulted to a plausible-looking number: an absent
 * backend must keep producing the pending state, not a convincing dashboard.
 */

const STAGE_LABEL: Record<FunnelStage["stage"], string> = {
  SOURCED: "Sourced",
  SCREENED: "Screened",
  SUBMITTED: "Submitted",
  INTERVIEWED: "Interviewed",
  OFFERED: "Offered",
  PLACED: "Placed",
};

/**
 * The hiring funnel as proportional bars.
 *
 * Bars are measured against the widest stage rather than the first, so the
 * chart still reads correctly if a later stage ever exceeds an earlier one —
 * which happens when candidates are re-submitted across requirements.
 *
 * The drop-off between stages is the number a recruiter is actually looking
 * for, so it is printed rather than left to be inferred from bar widths.
 */
export function FunnelPanel({ stages }: { stages: readonly FunnelStage[] }) {
  const max = Math.max(...stages.map((s) => s.count), 1);

  return (
    <ol className="space-y-3 p-5">
      {stages.map((stage, i) => {
        const previous = i > 0 ? stages[i - 1] : null;
        // Only meaningful when the previous stage actually had candidates;
        // "0% conversion from 0 candidates" is noise, not information.
        const conversion =
          previous && previous.count > 0
            ? Math.round((stage.count / previous.count) * 100)
            : null;

        return (
          <li key={stage.stage}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <span className="text-foreground text-sm font-medium">
                {STAGE_LABEL[stage.stage]}
              </span>
              <span className="flex items-baseline gap-2">
                {conversion !== null ? (
                  <span className="type-caption tabular-nums">{conversion}%</span>
                ) : null}
                <span className="text-foreground text-sm font-semibold tabular-nums">
                  {stage.count.toLocaleString()}
                </span>
              </span>
            </div>
            {/* Track + fill. Width is a layout property and animating it would
                cost layout every frame, so it is set once from data and left
                alone — this is a chart, not a transition. */}
            <div className="bg-muted h-2 w-full overflow-hidden rounded-[var(--radius-pill)]">
              <div
                className="bg-primary h-full rounded-[var(--radius-pill)]"
                style={{ width: `${(stage.count / max) * 100}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Candidate distribution across the four working statuses.
 *
 * Uses the shared status palette so a "Shortlisted" bar here is the same teal
 * as a "Shortlisted" badge in the candidates table. A dashboard that recolours
 * the same concept per panel makes people re-read the legend every time.
 */
export function PipelinePanel({ distribution }: { distribution: readonly PipelineDistribution[] }) {
  const total = distribution.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="space-y-4 p-5">
      {/* One stacked bar gives the shape of the pipeline at a glance; the list
          below gives the numbers. Segments with a zero count are dropped
          entirely rather than rendered at 0% width, which would otherwise
          collapse into a visible seam. */}
      {total > 0 ? (
        <div className="flex h-2.5 w-full overflow-hidden rounded-[var(--radius-pill)]">
          {distribution
            .filter((d) => d.count > 0)
            .map((d) => (
              <div
                key={d.status}
                className={cn("h-full", STATUS_PRESENTATION[d.status].dot)}
                style={{ width: `${(d.count / total) * 100}%` }}
              />
            ))}
        </div>
      ) : null}

      <ul className="space-y-2">
        {distribution.map((d) => (
          <li key={d.status} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span
                className={cn("size-2 rounded-full", STATUS_PRESENTATION[d.status].dot)}
                aria-hidden="true"
              />
              <span className="text-foreground text-sm">
                {STATUS_PRESENTATION[d.status].label}
              </span>
            </span>
            <span className="text-foreground text-sm font-semibold tabular-nums">
              {d.count.toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACTIVITY_ICON: Record<ActivityEntry["type"], LucideIcon> = {
  REQUIREMENT_CREATED: Briefcase,
  CANDIDATE_SOURCED: UserPlus,
  RESUME_PARSED: FileText,
  MATCH_COMPLETED: ListChecks,
  INTERVIEW_SCHEDULED: CalendarClock,
  OFFER_RELEASED: Handshake,
};

/**
 * Recent activity, with authorship made explicit.
 *
 * RAP automates work on the recruiter's behalf, which means the first question
 * about any line in this feed is "did I do that, or did the system?". The
 * contract already separates `agent` from `actor`; this renders that
 * distinction instead of flattening both into an anonymous event list. An
 * agent-authored row is marked as such — no shimmer, no pulsing, just an
 * attributed byline.
 */
export function ActivityPanel({ entries }: { entries: readonly ActivityEntry[] }) {
  return (
    <ul className="divide-border divide-y">
      {entries.map((entry) => {
        const Icon = ACTIVITY_ICON[entry.type];
        const byAgent = entry.agent !== null;

        return (
          <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
            <span
              className={cn(
                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-md)]",
                byAgent ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="text-foreground text-sm">{entry.message}</p>
              <p className="type-caption flex flex-wrap items-center gap-x-1.5">
                {byAgent ? (
                  <span className="text-primary inline-flex items-center gap-1 font-medium">
                    <Bot className="size-3" aria-hidden="true" />
                    {entry.agent}
                  </span>
                ) : (
                  <span>{entry.actor ?? "System"}</span>
                )}
                <span aria-hidden="true">·</span>
                <time dateTime={entry.occurredAt}>
                  {formatDistanceToNow(new Date(entry.occurredAt), { addSuffix: true })}
                </time>
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
