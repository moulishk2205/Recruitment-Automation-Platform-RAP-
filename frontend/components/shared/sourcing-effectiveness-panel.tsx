"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, CheckCircle2 } from "lucide-react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/states";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";
import { aiKeys, sourcingAnalyticsService } from "@/lib/api/services/ai.service";

/**
 * Sourcing effectiveness.
 *
 * Every figure is counted from completed AI sourcing runs — no estimates and no
 * placeholders. When no run has completed, `hasData` is false and this renders
 * an empty state rather than a grid of zeroes, because a zeroed dashboard reads
 * as a measured result rather than an absence of data.
 *
 * Provider rows show successes and failures side by side: a provider that
 * failed every run is a very different signal from one that was never enabled.
 */
export function SourcingEffectivenessPanel({
  className,
  bare = false,
}: {
  className?: string;
  /** No card chrome: for pages that separate sections with space, not boxes. */
  bare?: boolean;
}) {
  const query = useQuery({
    queryKey: aiKeys.sourcingEffectiveness(),
    queryFn: () => sourcingAnalyticsService.effectiveness(),
  });

  const heading = (
    <>
      <h2 className="font-heading text-sm font-semibold">Results by source</h2>
      <p className="text-muted-foreground text-xs">Measured across completed sourcing runs.</p>
    </>
  );

  const body = (
    <>
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          title="Sourcing effectiveness is unavailable"
          onRetry={() => void query.refetch()}
        />
      ) : !query.data?.hasData ? (
        <EmptyState
          icon={Activity}
          title="No sourcing runs yet"
          description="Find candidates for a requirement to see which sources produce results."
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <Metric label="Runs" value={query.data.runs} />
            <Metric label="Candidates found" value={query.data.candidatesFound} />
            <Metric label="Avg per run" value={query.data.avgCandidatesPerRun} />
            <Metric label="Duplicates merged" value={query.data.duplicatesMerged} />
          </div>

          {/*
              Partial runs are called out rather than folded into the totals:
              a candidate count gathered from half the sources should not be
              read the same way as one from all of them.
            */}
          {query.data.partialRuns > 0 ? (
            <p className="flex items-center gap-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              {query.data.partialRuns} of {query.data.succeededRuns} completed run
              {query.data.succeededRuns === 1 ? "" : "s"} reached only some sources.
            </p>
          ) : null}

          {query.data.byProvider.length > 0 ? (
            <div className="space-y-2">
              <p className="text-muted-foreground text-xs font-medium">Provider contribution</p>
              <ul className="space-y-1.5">
                {query.data.byProvider.map((row) => (
                  <li
                    key={row.provider}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="font-mono text-xs">{row.provider}</span>
                    <span className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                        {row.succeeded}
                      </span>
                      {row.failed > 0 ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {row.failed}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {query.data.candidatesRejected > 0 ? (
            <p className="text-muted-foreground text-xs">
              {query.data.candidatesRejected} sourced record
              {query.data.candidatesRejected === 1 ? " was" : "s were"} discarded as unusable (no
              identity or no professional information).
            </p>
          ) : null}
        </div>
      )}
    </>
  );

  if (bare) {
    return (
      <section className={cn("min-w-0", className)}>
        <header className="mb-4 space-y-0.5">{heading}</header>
        {body}
      </section>
    );
  }

  return (
    <Card className={cn(className)}>
      <CardHeader>{heading}</CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-muted/40 rounded-lg p-3">
      <p className="font-heading text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-muted-foreground text-xs">{label}</p>
    </div>
  );
}
