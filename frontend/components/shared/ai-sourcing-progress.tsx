"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Clock, X } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { Spinner } from "@/components/ui/spinner";
import type { AiJob, AiJobStatus } from "@/lib/api/contracts/ai";

export interface SourcingStep {
  id: string;
  label: string;
}

/**
 * The stages the sourcing run moves through.
 *
 * `id` matches the stage names the AI service reports in
 * `output.stagesCompleted`, so completion is read from the job rather than
 * assumed on a timer.
 */
export const SOURCING_STEPS: readonly SourcingStep[] = [
  { id: "sourcing", label: "Searching candidate sources" },
  { id: "compliance", label: "Evaluating compliance" },
  { id: "matching", label: "Matching against the requirement" },
  { id: "ranking", label: "Scoring and ranking candidates" },
];

const STATUS_LABEL: Record<AiJobStatus, string> = {
  QUEUED: "Queued",
  RUNNING: "Running",
  SUCCEEDED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export interface AiSourcingProgressProps {
  job: AiJob;
  reqId: string;
  className?: string;
}

/**
 * Sourcing progress, driven by the real job.
 *
 * Two rules shape this component:
 *
 * 1. **No invented percentages.** Progress is the count of stages the AI
 *    service actually reported complete. A queued job shows "Queued", not 7%.
 *    A fabricated number is worse than none — it tells the recruiter the run is
 *    further along than it is.
 *
 * 2. **Partial coverage is stated.** When some providers failed, the run still
 *    succeeds, and the banner says which sources were unavailable. "12
 *    candidates" alone would imply full coverage of a half-completed search.
 */
/** After this long on the search stage, explain why rather than leave a bare spinner. */
const SLOW_SEARCH_SECONDS = 20;

/**
 * Elapsed time on the search stage, plus why it can take a while.
 *
 * Public sources are fetched politely: Hacker News's robots.txt asks for 30
 * seconds between requests, so a fetch that is not already cached takes
 * minutes. A spinner with no explanation reads as a hang.
 */
function SlowSearchNote({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const started = Date.parse(since);
  if (Number.isNaN(started)) return null;
  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  if (seconds < SLOW_SEARCH_SECONDS) return null;

  const elapsed =
    seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;

  return (
    <p className="text-muted-foreground mt-4 flex items-start gap-2 text-sm">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Still searching ({elapsed}). Public sources are fetched politely, with pauses
        between requests, so a fresh fetch can take up to about 3 minutes. Later runs
        reuse the cached pages and finish in seconds.
      </span>
    </p>
  );
}

export function AiSourcingProgress({ job, reqId, className }: AiSourcingProgressProps) {
  const completed = new Set(job.output?.stagesCompleted ?? []);
  const done = SOURCING_STEPS.filter((s) => completed.has(s.id)).length;

  const failed = job.status === "FAILED" || job.status === "CANCELLED";
  const finished = job.status === "SUCCEEDED";
  const running = job.status === "RUNNING";

  // The first not-yet-complete stage is the one in flight — but only while the
  // job is actually running. A queued job has no active stage.
  const activeIndex = running ? done : -1;

  const coverage = job.output?.coverage;

  return (
    <section
      aria-label="Candidate search progress"
      aria-live="polite"
      className={cn("glass-card rounded-lg p-6", className)}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-heading flex items-center gap-2 text-base font-semibold">
            {failed ? <X className="size-4 text-rose-600 dark:text-rose-400" aria-hidden="true" /> : null}
            {failed ? "Candidate search failed" : finished ? "Candidate search finished" : "Searching for candidates"}
          </h2>
          <p className="text-muted-foreground font-mono text-xs">{reqId}</p>
        </div>

        {/* The real status, not a synthesised percentage. */}
        <span
          className={cn(
            "font-heading shrink-0 text-sm font-bold tabular-nums",
            failed ? "text-rose-600 dark:text-rose-400" : "text-teal-600 dark:text-teal-400",
          )}
        >
          {STATUS_LABEL[job.status]}
        </span>
      </div>

      {job.status === "QUEUED" ? (
        <p className="text-muted-foreground mt-4 text-sm">
          Waiting for the AI service to pick this up.
          {job.error ? ` ${job.error}` : ""}
        </p>
      ) : null}

      {failed && job.error ? (
        <p className="mt-4 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
          {job.error}
        </p>
      ) : null}

      {running && activeIndex === 0 ? (
        <SlowSearchNote since={job.startedAt ?? job.queuedAt} />
      ) : null}

      <ol className="mt-5 space-y-2.5">
        {SOURCING_STEPS.map((step, index) => {
          const isDone = completed.has(step.id);
          const isActive = index === activeIndex;

          return (
            <li
              key={step.id}
              className={cn(
                "flex items-center gap-3 text-sm transition-opacity duration-[190ms]",
                !isDone && !isActive && "opacity-40",
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full",
                  isDone && "bg-teal-500 text-white",
                  isActive && "bg-teal-500/15 text-teal-600 dark:text-teal-400",
                  !isDone && !isActive && "bg-muted",
                )}
              >
                {isDone ? (
                  <Check className="size-3" aria-hidden="true" />
                ) : isActive ? (
                  <Spinner size="xs" />
                ) : null}
              </span>
              <span className={cn(isActive && "font-medium")}>{step.label}</span>
            </li>
          );
        })}
      </ol>

      {/*
        Partial coverage. A run that reached only two of three sources still
        succeeds, and the recruiter needs to know which sources are missing
        before concluding the candidate pool is exhaustive.
      */}
      {coverage?.isPartial ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {coverage.note ??
              `Some sources were unavailable: ${coverage.providersFailed.join(", ")}.`}
          </span>
        </div>
      ) : null}

      {finished && job.output ? (
        <p className="text-muted-foreground mt-4 text-sm">
          {job.output.candidateCount} candidate
          {job.output.candidateCount === 1 ? "" : "s"} found
          {job.output.ingestion?.merged
            ? ` · ${job.output.ingestion.merged} duplicate${
                job.output.ingestion.merged === 1 ? "" : "s"
              } merged`
            : ""}
          .
        </p>
      ) : null}
    </section>
  );
}
