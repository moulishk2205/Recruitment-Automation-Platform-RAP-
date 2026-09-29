"use client";

import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { operationsKeys, operationsService } from "@/lib/api/services/operations.services";
import type { RecruiterWorkload } from "@/lib/api/contracts/operations";
import { downloadCsv } from "@/lib/utils/export-csv";
import { cn } from "@/lib/utils/cn";

/**
 * Recruiter capacity.
 *
 * These figures are **server-computed** by `GET /operations/workload` — not
 * aggregated client-side from a page of results, which is what an earlier draft
 * of this portal would have had to do before the endpoint existed.
 */
const columns: readonly DataColumn<RecruiterWorkload>[] = [
  {
    id: "recruiter",
    header: "Recruiter",
    cell: (row) => <span className="text-foreground font-medium">{row.recruiterName}</span>,
  },
  {
    id: "requirements",
    header: "Requirements",
    cell: (row) => <span className="tabular-nums">{row.activeRequirements}</span>,
  },
  {
    id: "candidates",
    header: "Candidates",
    hideOnMobile: true,
    cell: (row) => <span className="tabular-nums">{row.activeCandidates}</span>,
  },
  {
    id: "submissions",
    header: "Pending subs",
    cell: (row) => <span className="tabular-nums">{row.pendingSubmissions}</span>,
  },
  {
    id: "interviews",
    header: "Interviews",
    hideOnMobile: true,
    cell: (row) => <span className="tabular-nums">{row.upcomingInterviews}</span>,
  },
  {
    id: "utilisation",
    header: "Utilisation",
    cell: (row) => {
      if (row.utilizationPercent === null) {
        return (
          <span className="text-muted-foreground text-xs" title="No capacity configured">
            Not configured
          </span>
        );
      }
      const pct = Math.min(100, row.utilizationPercent);
      return (
        <div className="flex items-center gap-2">
          <div className="bg-muted h-1.5 w-16 overflow-hidden rounded-full">
            <div
              className={cn(
                "h-full rounded-full",
                pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-warning" : "bg-success",
              )}
              style={{ width: `${pct}%` }}
              aria-hidden="true"
            />
          </div>
          <span className="text-xs tabular-nums">{row.utilizationPercent}%</span>
        </div>
      );
    },
  },
  {
    id: "sla",
    header: "SLA",
    cell: (row) => (
      <div className="flex items-center gap-1.5">
        {row.slaBreached > 0 ? <Badge variant="danger">{row.slaBreached} breached</Badge> : null}
        {row.slaAtRisk > 0 ? <Badge variant="warning">{row.slaAtRisk} at risk</Badge> : null}
        {row.slaBreached === 0 && row.slaAtRisk === 0 ? (
          <Badge variant="success">Clear</Badge>
        ) : null}
      </div>
    ),
  },
];

export function WorkloadView() {
  const query = useQuery({
    queryKey: operationsKeys.workload(),
    queryFn: () => operationsService.listWorkload(),
  });

  const rows = query.data ?? [];

  return (
    <>
      <PageHeader
        title="Workload"
        description="Live capacity across the recruiting team."
        actions={
          <Button
            variant="ghost"
            size="md"
            disabled={rows.length === 0}
            onClick={() => {
              downloadCsv("recruiter-workload", rows, [
                { header: "Recruiter", value: (r) => r.recruiterName },
                { header: "Active requirements", value: (r) => r.activeRequirements },
                { header: "Active candidates", value: (r) => r.activeCandidates },
                { header: "Pending submissions", value: (r) => r.pendingSubmissions },
                { header: "Upcoming interviews", value: (r) => r.upcomingInterviews },
                { header: "Capacity", value: (r) => r.capacity },
                { header: "Utilisation %", value: (r) => r.utilizationPercent },
                { header: "SLA at risk", value: (r) => r.slaAtRisk },
                { header: "SLA breached", value: (r) => r.slaBreached },
              ]);
              toast.success(`Exported ${rows.length} recruiter(s)`);
            }}
          >
            <Download aria-hidden="true" />
            <span className="hidden sm:inline">Export</span>
          </Button>
        }
      />

      <DataTable
        columns={columns}
        query={query}
        resource="Recruiter workload"
        endpoint="GET /operations/workload"
        rowKey={(row) => row.recruiterId}
        emptyTitle="No recruiters to show"
        emptyDescription="Workload appears once recruiters have assigned work."
      />
    </>
  );
}
