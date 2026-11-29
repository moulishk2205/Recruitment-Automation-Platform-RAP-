"use client";

import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  MinusCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { interviewIntelligenceService } from "@/lib/api/services/ai.service";
import type { InterviewAnalysis, InterviewRecommendation } from "@/lib/api/contracts/ai";

const RECOMMENDATION_STYLE: Record<
  InterviewRecommendation,
  { label: string; icon: typeof CheckCircle2; className: string }
> = {
  PROCEED: {
    label: "Proceed",
    icon: CheckCircle2,
    className: "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10",
  },
  PROCEED_WITH_RESERVATIONS: {
    label: "Proceed with reservations",
    icon: MinusCircle,
    className: "text-amber-800 dark:text-amber-200 bg-amber-500/10",
  },
  DO_NOT_PROCEED: {
    label: "Do not proceed",
    icon: XCircle,
    className: "text-rose-700 dark:text-rose-300 bg-rose-500/10",
  },
  INSUFFICIENT_DATA: {
    label: "Insufficient data",
    icon: HelpCircle,
    className: "text-muted-foreground bg-muted",
  },
};

export interface InterviewIntelligenceProps {
  candidateId: string;
  requirementId?: string;
  candidateName?: string;
  className?: string;
}

/**
 * Interview intelligence for one candidate.
 *
 * Advisory throughout. The recommendation is derived from the panel's own
 * ratings, not from a model's impression, and the summary says so — the hiring
 * decision stays with the hiring manager.
 *
 * With no feedback recorded the backend answers `INSUFFICIENT_DATA`, which is
 * rendered as exactly that rather than as a neutral-looking verdict.
 */
export function InterviewIntelligence({
  candidateId,
  requirementId,
  candidateName,
  className,
}: InterviewIntelligenceProps) {
  const analyze = useMutation({
    mutationFn: () =>
      interviewIntelligenceService.analyze({ candidateId, requirementId }),
  });

  const analysis: InterviewAnalysis | undefined = analyze.data;

  return (
    <section
      aria-label="Interview intelligence"
      className={cn("glass-card space-y-4 rounded-lg p-5", className)}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-sm font-semibold">Interview intelligence</h2>
          <p className="text-muted-foreground text-xs">
            Advisory summary of recorded interview feedback
            {candidateName ? ` for ${candidateName}` : ""}.
          </p>
        </div>
        <Button
          size="sm"
          variant={analysis ? "secondary" : "primary"}
          onClick={() => analyze.mutate()}
          disabled={analyze.isPending}
        >
          {analyze.isPending ? <Spinner size="xs" /> : null}
          {analysis ? "Refresh" : "Analyse feedback"}
        </Button>
      </header>

      {analyze.isError ? (
        <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {analyze.error instanceof Error
              ? analyze.error.message
              : "Interview analysis is unavailable."}
          </span>
        </div>
      ) : null}

      {!analysis && !analyze.isPending && !analyze.isError ? (
        <p className="text-muted-foreground text-sm">
          Run an analysis to summarise this candidate&rsquo;s interview feedback.
        </p>
      ) : null}

      {analysis ? (
        <div className="space-y-4">
          {(() => {
            const style = RECOMMENDATION_STYLE[analysis.recommendation];
            const Icon = style.icon;
            return (
              <div
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium",
                  style.className,
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span>{style.label}</span>
                {analysis.panelSize > 0 ? (
                  <span className="ml-auto text-xs font-normal opacity-80">
                    {analysis.panelSize} interviewer
                    {analysis.panelSize === 1 ? "" : "s"}
                    {analysis.averageRating != null
                      ? ` · avg ${analysis.averageRating}/5`
                      : ""}
                    {" · confidence "}
                    {Math.round(analysis.confidence * 100)}%
                  </span>
                ) : null}
              </div>
            );
          })()}

          <p className="text-sm">{analysis.summary}</p>

          {/*
            Feedback withheld for referencing a protected characteristic.
            Shown prominently: it is neither summarised into the verdict nor
            silently discarded, because either would be wrong.
          */}
          {analysis.flaggedForReview.length > 0 ? (
            <div className="space-y-1.5 rounded-lg bg-amber-500/10 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                <ShieldAlert className="size-3.5" aria-hidden="true" />
                Withheld pending human review
              </p>
              <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-200">
                {analysis.flaggedForReview.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {analysis.strengths.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  Strengths
                </p>
                <ul className="text-muted-foreground space-y-1 text-sm">
                  {analysis.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {analysis.concerns.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Concerns
                </p>
                <ul className="text-muted-foreground space-y-1 text-sm">
                  {analysis.concerns.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {analysis.technicalSummary || analysis.behaviouralSummary ? (
            <div className="text-muted-foreground space-y-1 text-sm">
              {analysis.technicalSummary ? <p>{analysis.technicalSummary}</p> : null}
              {analysis.behaviouralSummary ? <p>{analysis.behaviouralSummary}</p> : null}
            </div>
          ) : null}

          {analysis.followUpQuestions.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold">Verify in the next interview</p>
              <ul className="text-muted-foreground list-inside list-disc space-y-1 text-sm">
                {analysis.followUpQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-muted-foreground border-t border-border/60 pt-3 text-[11px]">
            Advisory only. The hiring decision remains with the hiring manager.
          </p>
        </div>
      ) : null}
    </section>
  );
}
