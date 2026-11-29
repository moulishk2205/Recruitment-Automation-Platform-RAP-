"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";

import { pipelineMutations } from "@/lib/api/services/recruitment.services";
import type { PipelineCard, PipelineStage } from "@/lib/api/contracts/recruitment";
import { toUserMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils/cn";
import { Spinner } from "@/components/ui/spinner";

/** Stage order, matching the board columns. */
const STAGE_ORDER: readonly PipelineStage[] = [
  "SOURCED",
  "SCREENING",
  "SUBMITTED",
  "INTERVIEW",
  "OFFER",
  "PLACED",
];

const STAGE_LABEL: Record<PipelineStage, string> = {
  SOURCED: "Sourced",
  SCREENING: "Screening",
  SUBMITTED: "Submitted",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  PLACED: "Placed",
};

/**
 * Advance a pipeline card to the next stage.
 *
 * A single forward action rather than drag-and-drop: it is keyboard accessible,
 * works on touch, and maps exactly onto `PATCH /pipeline/:id/stage`. Drag-and-drop
 * can be layered on later over the same mutation.
 */
export function PipelineAdvanceButton({ card }: { card: PipelineCard }) {
  const queryClient = useQueryClient();
  const currentIndex = STAGE_ORDER.indexOf(card.stage);
  const nextStage = STAGE_ORDER[currentIndex + 1];

  const mutation = useMutation({
    mutationFn: (stage: PipelineStage) => pipelineMutations.transition(card.id, stage),
    onSuccess: (_data, stage) => {
      void queryClient.invalidateQueries({ queryKey: ["pipeline"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      void queryClient.invalidateQueries({ queryKey: ["candidates"] });
      toast.success(`Moved to ${STAGE_LABEL[stage]}`, { description: card.candidateName });
    },
    onError: (error) => {
      toast.error("Could not move candidate", { description: toUserMessage(error) });
    },
  });

  // Terminal stage — nothing to advance to.
  if (!nextStage) return null;

  return (
    <button
      type="button"
      disabled={mutation.isPending}
      onClick={(event) => {
        event.stopPropagation();
        mutation.mutate(nextStage);
      }}
      className={cn(
        "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring",
        "flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-60",
      )}
      aria-label={`Move ${card.candidateName} to ${STAGE_LABEL[nextStage]}`}
    >
      {mutation.isPending ? (
        <Spinner size="xs" />
      ) : (
        <ChevronRight className="size-3" aria-hidden="true" />
      )}
      {STAGE_LABEL[nextStage]}
    </button>
  );
}
