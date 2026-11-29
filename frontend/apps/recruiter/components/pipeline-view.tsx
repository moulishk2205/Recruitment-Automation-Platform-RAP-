"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { BackendPendingState } from "@/components/states/backend-pending-state";
import { ErrorState } from "@/components/states/error-state";
import { pipelineService, recruitmentKeys, requirementsService } from "@/lib/api/services/recruitment.services";
import { toPublicReqId } from "@/lib/utils/req-id";
import type { PipelineCard, PipelineStage } from "@/lib/api/contracts/recruitment";
import { isBackendPending } from "@/lib/api/errors";
import { matchScoreBand } from "@/lib/config/brand";
import { cn } from "@/lib/utils/cn";
import { PipelineAdvanceButton } from "@/apps/recruiter/components/pipeline-card-menu";
import { NewSubmissionDialog } from "@/apps/recruiter/components/new-submission-dialog";

const ENDPOINT = "GET /pipeline";

const STAGES: readonly { id: PipelineStage; label: string; accent: string }[] = [
  { id: "SOURCED", label: "Sourced", accent: "bg-status-new" },
  { id: "SCREENING", label: "Screening", accent: "bg-status-progress" },
  { id: "SUBMITTED", label: "Submitted", accent: "bg-brand-teal" },
  { id: "INTERVIEW", label: "Interview", accent: "bg-brand-light-teal" },
  { id: "OFFER", label: "Offer", accent: "bg-brand-gold" },
  { id: "PLACED", label: "Placed", accent: "bg-success" },
];

/**
 * Pipeline board. With `requirementId` it is one requirement's board, shown
 * inside that requirement's workspace; without, it spans every requirement and
 * offers a requirement filter.
 */
export function PipelineView({ requirementId: fixedRequirementId }: { requirementId?: string } = {}) {
  const [selectedRequirementId, setSelectedRequirementId] = useState("");
  const requirementId = fixedRequirementId ?? selectedRequirementId;
  const embedded = fixedRequirementId !== undefined;
  const requirements = useQuery({
    queryKey: recruitmentKeys.requirements(),
    queryFn: () => requirementsService.list(),
    enabled: !embedded,
  });

  const query = useQuery({
    queryKey: recruitmentKeys.pipeline({ requirementId }),
    queryFn: () => pipelineService.list({ requirementId }),
  });

  const cardsByStage = (query.data ?? []).reduce<Record<string, PipelineCard[]>>((acc, card) => {
    (acc[card.stage] ??= []).push(card);
    return acc;
  }, {});

  return (
    <>
      {embedded ? null : (
        <>
          <PageHeader
            title="Pipeline"
            description="Candidates by stage across your active requirements."
            actions={<NewSubmissionDialog />}
          />

          <div className="mb-4 max-w-xs">
            <Select
              aria-label="Filter by requirement"
              placeholder="All requirements"
              options={(requirements.data ?? []).map((r) => ({
                value: r.id,
                label: `${toPublicReqId(r.reference)} · ${r.title}`,
              }))}
              value={selectedRequirementId}
              onChange={(event) => setSelectedRequirementId(event.target.value)}
              disabled={!requirements.isSuccess}
            />
          </div>
        </>
      )}

      {/*
        The whole board is one query, so its unavailability is reported once
        here rather than repeated in every column — six identical notices would
        imply six independent failures.
      */}
      {query.isError ? (
        <div className="border-border bg-card mb-4 rounded-lg border">
          {isBackendPending(query.error) ? (
            <BackendPendingState resource="Pipeline stages" endpoint={ENDPOINT} dense />
          ) : (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} dense />
          )}
        </div>
      ) : null}

      {/* Board. Columns always render so the stage model is visible; only the
          contents of each column depend on the backend. */}
      <div className="-mx-1 flex scrollbar-thin gap-4 overflow-x-auto px-1 pb-2">
        {STAGES.map((stage) => {
          const cards = cardsByStage[stage.id] ?? [];

          return (
            <section
              key={stage.id}
              className="border-border bg-card flex w-72 shrink-0 flex-col rounded-lg border"
              aria-label={stage.label}
            >
              <header className="border-border flex items-center gap-2 border-b px-4 py-3">
                <span className={cn("size-2 rounded-full", stage.accent)} aria-hidden="true" />
                <h2 className="font-heading text-sm font-semibold">{stage.label}</h2>
                <span className="bg-muted text-muted-foreground ml-auto rounded-full px-2 py-0.5 text-xs tabular-nums">
                  {query.isSuccess ? cards.length : "—"}
                </span>
              </header>

              <div className="min-h-[16rem] flex-1 space-y-2 p-3">
                {query.isPending ? (
                  Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="border-border space-y-2 rounded-lg border p-3">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-full" />
                      <Skeleton className="h-1.5 w-1/2" />
                    </div>
                  ))
                ) : query.isError ? (
                  // Board-level notice above covers the reason; each column
                  // just shows an inert drop zone so the stage model stays legible.
                  <div className="border-border flex h-full min-h-[12rem] items-center justify-center rounded-lg border border-dashed">
                    <span className="text-muted-foreground/60 text-xs">No data</span>
                  </div>
                ) : cards.length === 0 ? (
                  <p className="text-muted-foreground px-2 py-8 text-center text-xs">
                    No candidates in this stage.
                  </p>
                ) : (
                  cards.map((card) => <PipelineCardItem key={card.id} card={card} />)
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

function PipelineCardItem({ card }: { card: PipelineCard }) {
  const band = card.matchScore !== null ? matchScoreBand(card.matchScore) : null;

  return (
    <article className="border-border bg-surface hover:border-primary/40 cursor-pointer space-y-1.5 rounded-lg border p-3 transition-colors">
      <p className="text-foreground text-sm font-medium">{card.candidateName}</p>
      <p className="text-muted-foreground truncate text-xs">{card.requirementTitle}</p>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        {card.matchScore !== null && band ? (
          <p className={cn("text-xs font-semibold tabular-nums", band.className)}>
            {card.matchScore}% match
          </p>
        ) : (
          <span />
        )}
        <PipelineAdvanceButton card={card} />
      </div>
    </article>
  );
}
