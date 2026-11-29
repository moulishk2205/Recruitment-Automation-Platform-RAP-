"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, ShieldAlert } from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { adminKeys, auditService } from "@/lib/api/services/admin.services";
import type { AuditLog } from "@/lib/api/contracts/admin";
import { matchesSearch } from "@/lib/utils/client-filters";
import { downloadCsv } from "@/lib/utils/export-csv";

const ENDPOINT = "GET /admin/audit-logs";

const OUTCOME_OPTIONS = [
  { value: "success", label: "Successful" },
  { value: "failure", label: "Failed" },
] as const;

const columns: readonly DataColumn<AuditLog>[] = [
  {
    id: "outcome",
    header: "",
    className: "w-8",
    cell: (row) =>
      row.success ? (
        <CheckCircle2 className="text-success size-4" aria-label="Success" />
      ) : (
        <ShieldAlert className="text-destructive size-4" aria-label="Failed" />
      ),
  },
  {
    id: "action",
    header: "Action",
    cell: (row) => (
      <div className="min-w-0">
        <p className="truncate font-mono text-xs font-medium">{row.action}</p>
        {row.resourceType ? (
          <p className="text-muted-foreground truncate text-xs">
            {row.resourceType}
            {row.resourceId ? ` · ${row.resourceId}` : ""}
          </p>
        ) : null}
      </div>
    ),
  },
  {
    id: "actor",
    header: "Actor",
    cell: (row) => (
      <div className="min-w-0">
        <p className="truncate text-sm">{row.actorId ?? "system"}</p>
        {row.actorRoles.length > 0 ? (
          <p className="text-muted-foreground truncate text-xs">{row.actorRoles.join(", ")}</p>
        ) : null}
      </div>
    ),
  },
  {
    id: "ip",
    header: "IP",
    hideOnMobile: true,
    cell: (row) => <span className="text-muted-foreground font-mono text-xs">{row.ip ?? "—"}</span>,
  },
  {
    id: "correlation",
    header: "Correlation",
    hideOnMobile: true,
    cell: (row) => (
      <span className="text-muted-foreground font-mono text-xs">
        {row.correlationId ? row.correlationId.slice(0, 8) : "—"}
      </span>
    ),
  },
  {
    id: "timestamp",
    header: "When",
    cell: (row) => (
      <span className="text-muted-foreground text-xs whitespace-nowrap">
        {format(parseISO(row.timestamp), "d MMM yyyy HH:mm:ss")}
      </span>
    ),
  },
];

/**
 * Immutable activity trail.
 *
 * The endpoint returns the most recent entries; outcome and free-text filtering
 * are applied client-side because the DTO exposes only pagination.
 */
export function AuditLogsView() {
  const [search, setSearch] = useState("");
  const [outcome, setOutcome] = useState("");

  const query = useQuery({
    queryKey: adminKeys.auditLogs(),
    queryFn: () => auditService.list(),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter(
        (row) =>
          (outcome === "" ||
            (outcome === "success" && row.success) ||
            (outcome === "failure" && !row.success)) &&
          matchesSearch(row, search, ["action", "actorId", "resourceType", "resourceId", "ip"]),
      ),
    [query.data, outcome, search],
  );

  const view = { ...query, data: filtered };
  const failures = filtered.filter((row) => !row.success).length;

  return (
    <>
      <PageHeader
        title="Audit logs"
        description="Every privileged action, who performed it, and whether it succeeded."
        actions={
          <Button
            variant="ghost"
            size="md"
            disabled={filtered.length === 0}
            onClick={() => {
              downloadCsv("audit-logs", filtered, [
                { header: "Timestamp", value: (l) => l.timestamp },
                { header: "Action", value: (l) => l.action },
                { header: "Success", value: (l) => (l.success ? "Yes" : "No") },
                { header: "Actor", value: (l) => l.actorId },
                { header: "Actor roles", value: (l) => l.actorRoles.join("; ") },
                { header: "Resource type", value: (l) => l.resourceType },
                { header: "Resource id", value: (l) => l.resourceId },
                { header: "IP", value: (l) => l.ip },
                { header: "Correlation id", value: (l) => l.correlationId },
              ]);
              toast.success(`Exported ${filtered.length} log entr(ies)`);
            }}
          >
            <Download aria-hidden="true" />
            <span className="hidden sm:inline">Export</span>
          </Button>
        }
      />

      <div className="space-y-4">
        {failures > 0 ? (
          <div
            role="status"
            className="border-destructive/25 bg-destructive/5 flex items-center gap-3 rounded-lg border p-3"
          >
            <ShieldAlert className="text-destructive size-4 shrink-0" aria-hidden="true" />
            <p className="text-sm">
              <Badge variant="danger">{failures}</Badge> failed action
              {failures === 1 ? "" : "s"} in the current view.
            </p>
          </div>
        ) : null}

        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by action, actor, resource or IP…"
          filters={[
            {
              id: "outcome",
              label: "Outcome",
              options: OUTCOME_OPTIONS,
              value: outcome,
              onChange: setOutcome,
            },
          ]}
        />

        <DataTable
          columns={columns}
          query={view}
          resource="Audit logs"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          emptyTitle="No matching activity"
          emptyDescription="Adjust the filters to widen the search."
        />
      </div>
    </>
  );
}
