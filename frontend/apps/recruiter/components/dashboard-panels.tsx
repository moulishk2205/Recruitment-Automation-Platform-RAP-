"use client";

import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import {
  ArrowRight,
  Bot,
  CheckCheck,
  ChevronRight,
  CalendarClock,
  FileText,
  Handshake,
  ListChecks,
  UserPlus,
  Briefcase,
  type LucideIcon,
} from "lucide-react";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
    <ol className="space-y-3">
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
    <div className="space-y-4">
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
          <li key={entry.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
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

/* ===========================================================================
 * Desk strip.
 *
 * The second level of the page: six figures in the order work flows. They
 * are reference, not the call to action, so they sit unboxed and smaller than
 * the focus panel's number; spacing separates them, not borders.
 * =========================================================================== */

export interface DeskFigure {
  key: string;
  label: string;
  value: number;
  /** One short line under the number; omit rather than pad. */
  note?: string | null;
  href?: string;
}

export function DeskStrip({ figures }: { figures: readonly DeskFigure[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 xl:grid-cols-6">
      {figures.map((figure) => {
        const body = (
          <>
            <dt className="type-label">{figure.label}</dt>
            <dd className="font-heading text-foreground mt-1.5 text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums">
              {figure.value.toLocaleString()}
            </dd>
            {figure.note ? <dd className="type-caption mt-1.5">{figure.note}</dd> : null}
          </>
        );
        return figure.href ? (
          <Link
            key={figure.key}
            href={figure.href}
            className="hover:bg-muted/70 focus-visible:outline-ring -mx-2.5 -my-2 block rounded-[var(--radius-md)] px-2.5 py-2 transition-colors duration-[var(--duration-fast)] focus-visible:outline-2"
          >
            {body}
          </Link>
        ) : (
          <div key={figure.key}>{body}</div>
        );
      })}
    </dl>
  );
}

/* ===========================================================================
 * Focus panel.
 *
 * The first thing the eye lands on, and the only tinted surface on the page.
 * One number answers "what is waiting on me?", one button starts the work,
 * and the queue beside it says where the number comes from. Every line is
 * derived from real records: new candidates on a requirement, and working
 * requirements nobody has searched for yet.
 * =========================================================================== */

export interface AttentionItem {
  id: string;
  reqId: string;
  title: string;
  client: string;
  kind: "review" | "empty";
  count: number;
  href: string;
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

export function FocusPanel({
  items,
  partial,
}: {
  items: readonly AttentionItem[];
  /** True when the candidate list hit its page cap, so counts are minimums. */
  partial: boolean;
}) {
  const review = items.filter((i) => i.kind === "review");
  const empty = items.filter((i) => i.kind === "empty");
  const waiting = review.reduce((sum, i) => sum + i.count, 0);
  const lead = review[0] ?? empty[0] ?? null;

  return (
    <section
      aria-labelledby="focus-title"
      className="bg-primary/[0.045] ring-primary/15 grid overflow-hidden rounded-xl ring-1 ring-inset lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] dark:bg-primary/[0.07]"
    >
      <div className="flex flex-col p-6 lg:p-7">
        <h2 id="focus-title" className="type-label text-primary">
          Waiting on you
        </h2>

        {waiting > 0 && lead ? (
          <>
            <p className="font-heading text-foreground mt-3 text-[3.5rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">
              {waiting.toLocaleString()}
              {partial ? "+" : ""}
            </p>
            <p className="text-muted-foreground mt-2.5 max-w-[24rem] text-sm leading-relaxed">
              new {plural(waiting, "candidate")} to review across {review.length}{" "}
              {plural(review.length, "requirement")}.
              {review.length > 1 ? " Start with the one that has the most." : null}
            </p>
            <div className="mt-6">
              <Button asChild size="md">
                <Link href={lead.href}>
                  Review {lead.reqId}
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </>
        ) : lead ? (
          <>
            <p className="font-heading text-foreground mt-3 text-2xl leading-tight font-semibold tracking-tight">
              No new candidates to review
            </p>
            <p className="text-muted-foreground mt-2 max-w-[24rem] text-sm leading-relaxed">
              {empty.length} working {plural(empty.length, "requirement")}{" "}
              {plural(empty.length, "has", "have")} no candidates yet.
            </p>
            <div className="mt-6">
              <Button asChild size="md">
                <Link href={lead.href}>
                  Find candidates for {lead.reqId}
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="font-heading text-foreground mt-3 flex items-center gap-2.5 text-2xl leading-tight font-semibold tracking-tight">
              <CheckCheck className="text-primary size-6" aria-hidden="true" />
              You&apos;re all caught up
            </p>
            <p className="text-muted-foreground mt-2 max-w-[24rem] text-sm leading-relaxed">
              When a search finds new candidates, they wait here until you review them.
            </p>
          </>
        )}
      </div>

      <div className="border-primary/15 border-t p-2 lg:border-t-0 lg:border-l lg:p-3">
        <p className="type-label px-3 pt-2 pb-1.5">Review queue</p>
        {items.length === 0 ? (
          <p className="type-caption px-3 pb-3">Empty. Nothing needs a decision right now.</p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="group hover:bg-background/80 focus-visible:outline-ring flex items-center gap-4 rounded-[var(--radius-md)] px-3 py-2.5 transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground truncate text-sm font-medium">{item.title}</p>
                    <p className="type-caption truncate">
                      <span className="text-primary font-mono font-semibold">{item.reqId}</span>
                      <span aria-hidden="true"> · </span>
                      {item.client}
                    </p>
                  </div>
                  {item.kind === "review" ? (
                    <p className="shrink-0 text-right">
                      <span className="text-foreground block text-sm font-semibold tabular-nums">
                        {item.count.toLocaleString()}
                        {partial ? "+" : ""}
                      </span>
                      <span className="type-caption">new to review</span>
                    </p>
                  ) : (
                    <p className="type-caption shrink-0">No candidates yet</p>
                  )}
                  <ChevronRight
                    className="text-muted-foreground size-4 shrink-0 transition-transform duration-[var(--duration-fast)] group-hover:translate-x-0.5 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Same geometry as the focus panel, so nothing jumps when it loads. */
export function FocusPanelSkeleton() {
  return (
    <div className="bg-primary/[0.045] ring-primary/15 grid rounded-xl ring-1 ring-inset lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] dark:bg-primary/[0.07]">
      <div className="space-y-3 p-6 lg:p-7">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-14 w-24 rounded-md" />
        <Skeleton className="h-3 w-64 rounded" />
        <Skeleton className="mt-6 h-10 w-44 rounded-[var(--radius-md)]" />
      </div>
      <div className="border-primary/15 space-y-2 border-t p-5 lg:border-t-0 lg:border-l">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    </div>
  );
}

/** A dashboard section with no box: heading, one-line purpose, content. */
export function QuietSection({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("min-w-0", className)}>
      <header className="mb-4">
        <h2 className="text-foreground text-sm font-semibold">{title}</h2>
        {description ? <p className="type-caption mt-0.5">{description}</p> : null}
      </header>
      {children}
    </section>
  );
}
