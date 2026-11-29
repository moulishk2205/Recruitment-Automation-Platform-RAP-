"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, RotateCcw, XCircle } from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { FormField } from "@/components/shared/form-field";
import { Can } from "@/components/auth/can";
import { recruitmentKeys, submissionsService } from "@/lib/api/services/recruitment.services";
import { submissionsReviewMutations } from "@/lib/api/services/operations.review";
import type { Submission } from "@/lib/api/contracts/recruitment";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { matchesSearch } from "@/lib/utils/client-filters";
import { toUserMessage } from "@/lib/api/errors";

const ENDPOINT = "GET /submissions";

/** RM decisions available on a submission awaiting approval. */
type Decision = "approve" | "reject" | "request-changes";

const DECISION_COPY: Record<Decision, { title: string; verb: string; hint: string }> = {
  approve: {
    title: "Approve submission",
    verb: "Approve",
    hint: "Clears the submission for the Account Manager to send to the client.",
  },
  reject: {
    title: "Reject submission",
    verb: "Reject",
    hint: "Ends this submission. The candidate stays available for other requirements.",
  },
  "request-changes": {
    title: "Request changes",
    verb: "Request changes",
    hint: "Returns the submission to the recruiter with your notes.",
  },
};

function DecisionDialog({
  submission,
  decision,
  onClose,
}: {
  submission: Submission | null;
  decision: Decision | null;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState("");
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => submissionsReviewMutations.decide(submission!.id, decision!, notes),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["submissions"] });
      void queryClient.invalidateQueries({ queryKey: ["operations"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      toast.success(`${DECISION_COPY[decision!].verb}d`, {
        description: submission?.candidateName,
      });
      setNotes("");
      onClose();
    },
    onError: (error) => toast.error("Action failed", { description: toUserMessage(error) }),
  });

  const copy = decision ? DECISION_COPY[decision] : null;
  // Sending a submission back without saying why is not actionable for the recruiter.
  const notesRequired = decision === "request-changes" || decision === "reject";
  const canSubmit = !notesRequired || notes.trim().length >= 3;

  return (
    <Dialog open={decision !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{copy?.title}</DialogTitle>
          <DialogDescription>
            {submission?.candidateName} → {submission?.requirementTitle} ({submission?.clientName})
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <p className="text-muted-foreground text-sm">{copy?.hint}</p>
          <FormField
            id="decision-notes"
            label="Notes"
            required={notesRequired}
            hint={notesRequired ? undefined : "Optional — recorded on the submission timeline."}
            error={
              notesRequired && notes.length > 0 && !canSubmit
                ? "Add at least a few words"
                : undefined
            }
          >
            <Textarea
              id="decision-notes"
              rows={4}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={
                decision === "request-changes"
                  ? "What does the recruiter need to change?"
                  : "Context for the audit trail…"
              }
            />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            variant={decision === "reject" ? "destructive" : "primary"}
            loading={mutation.isPending}
            loadingText="Submitting…"
            disabled={!canSubmit}
            onClick={() => mutation.mutate()}
          >
            {copy?.verb}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The Operations quality gate.
 *
 * Keys off `domainStatus`, not `status` — `status` is the simplified
 * recruiter-facing label, while `domainStatus` carries the real workflow state
 * machine. The queue is `domainStatus === "PENDING_RM_APPROVAL"`.
 */
export function ReviewQueueView() {
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("PENDING_RM_APPROVAL");
  const [target, setTarget] = useState<Submission | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);

  const query = useQuery({
    queryKey: recruitmentKeys.submissions(),
    queryFn: () => submissionsService.list(),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter(
        (row) =>
          (scope === "" || row.domainStatus === scope) &&
          matchesSearch(row, search, [
            "candidateName",
            "requirementTitle",
            "clientName",
            "submittedBy",
          ]),
      ),
    [query.data, scope, search],
  );

  const view = { ...query, data: filtered };
  const pending = (query.data ?? []).filter((r) => r.domainStatus === "PENDING_RM_APPROVAL").length;

  const columns: readonly DataColumn<Submission>[] = [
    {
      id: "candidate",
      header: "Candidate",
      cell: (row) => (
        <div className="min-w-0">
          <p className="text-foreground truncate font-medium">{row.candidateName}</p>
          <p className="text-muted-foreground truncate text-xs">
            submitted by {row.submittedBy ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "requirement",
      header: "Requirement",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate">{row.requirementTitle}</p>
          <p className="text-muted-foreground truncate text-xs">{row.clientName}</p>
        </div>
      ),
    },
    {
      id: "rate",
      header: "Rate",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-muted-foreground tabular-nums">
          {row.submittedRate !== null ? `${row.currency} ${row.submittedRate}` : "—"}
        </span>
      ),
    },
    {
      id: "submitted",
      header: "Submitted",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-muted-foreground text-xs whitespace-nowrap">
          {format(parseISO(row.submittedAt), "d MMM yyyy")}
        </span>
      ),
    },
    {
      id: "state",
      header: "Workflow state",
      cell: (row) => (
        <Badge variant={row.domainStatus === "PENDING_RM_APPROVAL" ? "warning" : "neutral"}>
          {(row.domainStatus ?? row.status).replaceAll("_", " ")}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      className: "text-right",
      cell: (row) =>
        row.domainStatus === "PENDING_RM_APPROVAL" ? (
          <div className="flex items-center justify-end gap-1">
            <Can permission={PERMISSIONS.SUBMISSION_REVIEW}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Request changes for ${row.candidateName}`}
                onClick={() => {
                  setTarget(row);
                  setDecision("request-changes");
                }}
              >
                <RotateCcw aria-hidden="true" />
                Changes
              </Button>
            </Can>
            <Can permission={PERMISSIONS.SUBMISSION_APPROVE}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Reject ${row.candidateName}`}
                onClick={() => {
                  setTarget(row);
                  setDecision("reject");
                }}
              >
                <XCircle aria-hidden="true" />
                Reject
              </Button>
              <Button
                size="sm"
                aria-label={`Approve ${row.candidateName}`}
                onClick={() => {
                  setTarget(row);
                  setDecision("approve");
                }}
              >
                <CheckCircle2 aria-hidden="true" />
                Approve
              </Button>
            </Can>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">No action</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Review queue"
        description="Submissions awaiting Operations approval before they reach the client."
      />

      <div className="space-y-4">
        {pending > 0 ? (
          <div
            role="status"
            className="border-warning/35 bg-warning/5 flex items-center gap-3 rounded-lg border p-3"
          >
            <Badge variant="warning">{pending}</Badge>
            <p className="text-sm">submission{pending === 1 ? "" : "s"} awaiting your decision.</p>
          </div>
        ) : null}

        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by candidate, requirement or client…"
          filters={[
            {
              id: "scope",
              label: "Workflow state",
              options: [
                { value: "PENDING_RM_APPROVAL", label: "Awaiting approval" },
                { value: "RM_CHANGES_REQUESTED", label: "Changes requested" },
                { value: "RM_APPROVED", label: "Approved" },
                { value: "CLIENT_SUBMITTED", label: "Sent to client" },
                { value: "INTERVIEW_REQUESTED", label: "Interview requested" },
                { value: "REJECTED", label: "Rejected" },
              ],
              value: scope,
              onChange: setScope,
            },
          ]}
        />

        <DataTable
          columns={columns}
          query={view}
          resource="Submissions"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          emptyTitle="Nothing in this state"
          emptyDescription="Change the workflow-state filter to see other submissions."
        />
      </div>

      <DecisionDialog
        submission={target}
        decision={decision}
        onClose={() => {
          setDecision(null);
          setTarget(null);
        }}
      />
    </>
  );
}
