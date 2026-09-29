"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { recruitmentKeys, requirementsService } from "@/lib/api/services/recruitment.services";
import type { Requirement } from "@/lib/api/contracts/recruitment";
import { matchesSearch } from "@/lib/utils/client-filters";
import { downloadCsv } from "@/lib/utils/export-csv";
import { toPublicReqId } from "@/lib/utils/req-id";
import { ROUTES } from "@/lib/config/routes";
import { NewRequirementDialog } from "@/apps/recruiter/components/new-requirement-dialog";

const ENDPOINT = "GET /requirements";

/** Must stay in lockstep with the backend `RequirementStatus` enum — an unknown
 *  value is rejected by the ValidationPipe with a 400, not ignored. */
const STATUS_OPTIONS = [
  { value: "DRAFT", label: "Draft" },
  { value: "OPEN", label: "Open" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "SOURCING", label: "Sourcing" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "ON_HOLD", label: "On hold" },
  { value: "CLOSED", label: "Closed" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;

const PRIORITY_OPTIONS = [
  { value: "CRITICAL", label: "Critical" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
] as const;

const TYPE_OPTIONS = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "W2", label: "W2" },
  { value: "C2C", label: "C2C" },
  { value: "TEMP_1099", label: "1099" },
] as const;

const columns: readonly DataColumn<Requirement>[] = [
  {
    id: "reqId",
    header: "REQ_ID",
    className: "w-[9.5rem]",
    cell: (row) => (
      <span className="text-muted-foreground font-mono text-xs whitespace-nowrap">
        {toPublicReqId(row.reference)}
      </span>
    ),
  },
  {
    id: "title",
    header: "Requirement",
    cell: (row) => (
      // The requirement name is the entry point to its workspace, so it reads
      // and behaves as a link rather than as table text.
      <Link
        href={ROUTES.recruiter.requirementCandidates(toPublicReqId(row.reference))}
        className="group focus-visible:outline-ring -m-1 flex min-w-0 items-center gap-1 rounded p-1 focus-visible:outline-2"
      >
        <span className="text-foreground group-hover:text-primary truncate font-medium transition-colors">
          {row.title}
        </span>
        <ChevronRight
          className="text-muted-foreground group-hover:text-primary size-3.5 shrink-0 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100"
          aria-hidden="true"
        />
      </Link>
    ),
  },
  {
    id: "client",
    header: "Client",
    hideOnMobile: true,
    cell: (row) => <span className="text-muted-foreground">{row.clientName}</span>,
  },
  {
    id: "location",
    header: "Location",
    hideOnMobile: true,
    cell: (row) => (
      <span className="text-muted-foreground">
        {row.location}
        {row.remote ? " · Remote" : ""}
      </span>
    ),
  },
  {
    id: "type",
    header: "Type",
    hideOnMobile: true,
    cell: (row) => <Badge variant="neutral">{row.employmentType}</Badge>,
  },
  {
    id: "openings",
    header: "Submitted / Openings",
    hideOnMobile: true,
    cell: (row) => (
      <span className="text-muted-foreground tabular-nums">
        {row.submittedCount} / {row.openings}
      </span>
    ),
  },
  {
    id: "priority",
    header: "Priority",
    hideOnMobile: true,
    cell: (row) => (
      <Badge
        variant={row.priority === "CRITICAL" || row.priority === "HIGH" ? "warning" : "neutral"}
      >
        {row.priority}
      </Badge>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (row) => <Badge variant="primary">{row.status}</Badge>,
  },
];

export function RequirementsView() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [type, setType] = useState("");

  // status and priority are real backend filters; employmentType and free-text
  // search are not modelled by the API, so they narrow the loaded rows locally.
  const query = useQuery({
    queryKey: recruitmentKeys.requirements({ status, priority }),
    queryFn: () => requirementsService.list({ status, priority }),
  });

  const filtered = useMemo(() => {
    const rows = query.data ?? [];
    return rows.filter(
      (row) =>
        (type === "" || row.employmentType === type) &&
        // Searching by the quoted id ("RQ-26-0000001") must work, so the public
        // form is matched alongside the raw backend reference.
        (matchesSearch(row, search, ["title", "reference", "clientName", "location", "skills"]) ||
          toPublicReqId(row.reference).toLowerCase().includes(search.trim().toLowerCase())),
    );
  }, [query.data, type, search]);

  const view = { ...query, data: filtered };

  return (
    <>
      <PageHeader
        title="Requirements"
        description="Client hiring requirements and their sourcing progress."
        actions={
          <>
            <Button
              variant="ghost"
              size="md"
              disabled={filtered.length === 0}
              onClick={() => {
                downloadCsv("requirements", filtered, [
                  { header: "REQ_ID", value: (r) => toPublicReqId(r.reference) },
                  { header: "Title", value: (r) => r.title },
                  { header: "Client", value: (r) => r.clientName },
                  { header: "Location", value: (r) => r.location },
                  { header: "Remote", value: (r) => (r.remote ? "Yes" : "No") },
                  { header: "Type", value: (r) => r.employmentType },
                  { header: "Priority", value: (r) => r.priority },
                  { header: "Status", value: (r) => r.status },
                  { header: "Openings", value: (r) => r.openings },
                  { header: "Submitted", value: (r) => r.submittedCount },
                  { header: "Skills", value: (r) => r.skills.join("; ") },
                  { header: "Owner", value: (r) => r.ownerName },
                ]);
                toast.success(`Exported ${filtered.length} requirement(s)`);
              }}
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
            <NewRequirementDialog />
          </>
        }
      />

      <div className="space-y-4">
        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by REQ_ID, title, client or skill…"
          filters={[
            {
              id: "status",
              label: "Status",
              options: STATUS_OPTIONS,
              value: status,
              onChange: setStatus,
            },
            {
              id: "priority",
              label: "Priority",
              options: PRIORITY_OPTIONS,
              value: priority,
              onChange: setPriority,
            },
            { id: "type", label: "Type", options: TYPE_OPTIONS, value: type, onChange: setType },
          ]}
        />

        <DataTable
          columns={columns}
          query={view}
          resource="Requirements"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          emptyTitle="No requirements yet"
          emptyDescription="Requirements created by you or your clients will appear here."
        />
      </div>
    </>
  );
}
