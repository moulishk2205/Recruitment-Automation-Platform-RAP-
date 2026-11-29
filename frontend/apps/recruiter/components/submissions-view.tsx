"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { recruitmentKeys, submissionsService } from "@/lib/api/services/recruitment.services";
import type { Submission } from "@/lib/api/contracts/recruitment";
import { matchesSearch } from "@/lib/utils/client-filters";
import { downloadCsv } from "@/lib/utils/export-csv";
import { NewSubmissionDialog } from "@/apps/recruiter/components/new-submission-dialog";

const ENDPOINT = "GET /submissions";

const STATUS_OPTIONS = [
  { value: "SUBMITTED", label: "Submitted" },
  { value: "CLIENT_REVIEW", label: "Client review" },
  { value: "INTERVIEW", label: "Interview" },
  { value: "OFFERED", label: "Offered" },
  { value: "PLACED", label: "Placed" },
  { value: "REJECTED", label: "Rejected" },
] as const;

function statusVariant(status: Submission["status"]) {
  switch (status) {
    case "PLACED":
      return "success" as const;
    case "OFFERED":
    case "INTERVIEW":
      return "primary" as const;
    case "REJECTED":
      return "danger" as const;
    case "CLIENT_REVIEW":
      return "warning" as const;
    default:
      return "neutral" as const;
  }
}

const columns: readonly DataColumn<Submission>[] = [
  {
    id: "candidate",
    header: "Candidate",
    cell: (row) => <span className="text-foreground font-medium">{row.candidateName}</span>,
  },
  {
    id: "requirement",
    header: "Requirement",
    cell: (row) => (
      <div className="min-w-0">
        <p className="text-foreground truncate">{row.requirementTitle}</p>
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
    id: "submittedAt",
    header: "Submitted",
    hideOnMobile: true,
    cell: (row) => (
      <span className="text-muted-foreground">
        {format(parseISO(row.submittedAt), "d MMM yyyy")}
      </span>
    ),
  },
  {
    id: "submittedBy",
    header: "By",
    hideOnMobile: true,
    cell: (row) => <span className="text-muted-foreground">{row.submittedBy ?? "—"}</span>,
  },
  {
    id: "status",
    header: "Status",
    cell: (row) => <Badge variant={statusVariant(row.status)}>{row.status}</Badge>,
  },
];

export function SubmissionsView() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  // `status` is a real backend filter; free-text search is not modelled by the
  // API, so it narrows the loaded rows locally.
  const query = useQuery({
    queryKey: recruitmentKeys.submissions({ status }),
    queryFn: () => submissionsService.list({ status }),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter((row) =>
        matchesSearch(row, search, [
          "candidateName",
          "requirementTitle",
          "clientName",
          "submittedBy",
        ]),
      ),
    [query.data, search],
  );

  const view = { ...query, data: filtered };

  return (
    <>
      <PageHeader
        title="Submissions"
        description="Candidates submitted to clients and where each one stands."
        actions={
          <>
            <Button
              variant="ghost"
              size="md"
              disabled={filtered.length === 0}
              onClick={() => {
                downloadCsv("submissions", filtered, [
                  { header: "Candidate", value: (r) => r.candidateName },
                  { header: "Requirement", value: (r) => r.requirementTitle },
                  { header: "Client", value: (r) => r.clientName },
                  { header: "Status", value: (r) => r.status },
                  { header: "Rate", value: (r) => r.submittedRate },
                  { header: "Currency", value: (r) => r.currency },
                  { header: "Submitted at", value: (r) => r.submittedAt },
                  { header: "Submitted by", value: (r) => r.submittedBy },
                ]);
                toast.success(`Exported ${filtered.length} submission(s)`);
              }}
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
            <NewSubmissionDialog />
          </>
        }
      />

      <div className="space-y-4">
        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by candidate, requirement or client…"
          filters={[
            {
              id: "status",
              label: "Status",
              options: STATUS_OPTIONS,
              value: status,
              onChange: setStatus,
            },
          ]}
        />

        <DataTable
          columns={columns}
          query={view}
          resource="Submissions"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          emptyTitle="No submissions yet"
          emptyDescription="Candidates you submit to clients will be tracked here."
        />
      </div>
    </>
  );
}
