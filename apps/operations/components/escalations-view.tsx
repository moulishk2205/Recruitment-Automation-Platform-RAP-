"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, parseISO } from "date-fns";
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
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { FormField } from "@/components/shared/form-field";
import { Can } from "@/components/auth/can";
import { operationsKeys, operationsService } from "@/lib/api/services/operations.services";
import type { Escalation } from "@/lib/api/contracts/operations";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { toUserMessage } from "@/lib/api/errors";

function severityVariant(sev: Escalation["severity"]) {
  if (sev === "CRITICAL" || sev === "HIGH") return "danger" as const;
  if (sev === "MEDIUM") return "warning" as const;
  return "neutral" as const;
}

function statusVariant(status: Escalation["status"]) {
  if (status === "OPEN") return "danger" as const;
  if (status === "ACKNOWLEDGED") return "warning" as const;
  return "success" as const;
}

function ResolveDialog({
  escalation,
  onClose,
}: {
  escalation: Escalation | null;
  onClose: () => void;
}) {
  const [resolution, setResolution] = useState("");
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => operationsService.resolveEscalation(escalation!.id, resolution),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operations"] });
      toast.success("Escalation resolved");
      setResolution("");
      onClose();
    },
    onError: (error) => toast.error("Could not resolve", { description: toUserMessage(error) }),
  });

  return (
    <Dialog open={escalation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Resolve escalation</DialogTitle>
          <DialogDescription>{escalation?.reason}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <FormField
            id="resolution"
            label="Resolution"
            required
            hint="Recorded on the escalation for audit."
          >
            <Textarea
              id="resolution"
              rows={4}
              value={resolution}
              onChange={(event) => setResolution(event.target.value)}
              placeholder="What was done to resolve this?"
            />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            loading={mutation.isPending}
            loadingText="Resolving…"
            disabled={resolution.trim().length < 3}
            onClick={() => mutation.mutate()}
          >
            Resolve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AcknowledgeButton({ escalation }: { escalation: Escalation }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => operationsService.acknowledgeEscalation(escalation.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operations"] });
      toast.success("Acknowledged");
    },
    onError: (error) => toast.error("Could not acknowledge", { description: toUserMessage(error) }),
  });

  return (
    <Button
      variant="ghost"
      size="sm"
      loading={mutation.isPending}
      onClick={() => mutation.mutate()}
    >
      Acknowledge
    </Button>
  );
}

export function EscalationsView() {
  const [resolving, setResolving] = useState<Escalation | null>(null);

  const query = useQuery({
    queryKey: operationsKeys.escalations(),
    queryFn: () => operationsService.listEscalations(),
  });

  const columns: readonly DataColumn<Escalation>[] = [
    {
      id: "reason",
      header: "Escalation",
      cell: (row) => (
        <div className="min-w-0">
          <p className="text-foreground truncate font-medium">{row.reason}</p>
          <p className="text-muted-foreground truncate text-xs">
            {row.entityType} · {row.entityId}
          </p>
        </div>
      ),
    },
    {
      id: "raised",
      header: "Raised",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-muted-foreground text-xs whitespace-nowrap">
          {formatDistanceToNow(parseISO(row.raisedAt))} ago
        </span>
      ),
    },
    {
      id: "assignee",
      header: "Assigned",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-muted-foreground">{row.assignedTo ?? "Unassigned"}</span>
      ),
    },
    {
      id: "severity",
      header: "Severity",
      cell: (row) => <Badge variant={severityVariant(row.severity)}>{row.severity}</Badge>,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <Badge variant={statusVariant(row.status)}>{row.status}</Badge>,
    },
    {
      id: "actions",
      header: "",
      className: "text-right",
      cell: (row) =>
        row.status === "RESOLVED" ? (
          <span className="text-muted-foreground text-xs">Closed</span>
        ) : (
          <Can permission={PERMISSIONS.ESCALATION_MANAGE}>
            <div className="flex items-center justify-end gap-1">
              {row.status === "OPEN" ? <AcknowledgeButton escalation={row} /> : null}
              <Button size="sm" onClick={() => setResolving(row)}>
                Resolve
              </Button>
            </div>
          </Can>
        ),
    },
  ];

  const open = (query.data ?? []).filter((r) => r.status !== "RESOLVED").length;

  return (
    <>
      <PageHeader title="Escalations" description="Issues raised for Operations to unblock." />

      <div className="space-y-4">
        {open > 0 ? (
          <div
            role="status"
            className="border-destructive/25 bg-destructive/5 flex items-center gap-3 rounded-lg border p-3"
          >
            <Badge variant="danger">{open}</Badge>
            <p className="text-sm">open escalation{open === 1 ? "" : "s"} needing attention.</p>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          query={query}
          resource="Escalations"
          endpoint="GET /operations/escalations"
          rowKey={(row) => row.id}
          emptyTitle="No escalations"
          emptyDescription="Nothing has been escalated to Operations."
        />
      </div>

      <ResolveDialog escalation={resolving} onClose={() => setResolving(null)} />
    </>
  );
}
