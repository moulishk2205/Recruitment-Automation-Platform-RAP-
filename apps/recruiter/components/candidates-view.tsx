"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Download, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable } from "@/components/shared/data-table";
import { CANDIDATE_COLUMNS } from "@/apps/recruiter/components/candidate-columns";
import { candidatesService, recruitmentKeys } from "@/lib/api/services/recruitment.services";
import type { Candidate } from "@/lib/api/contracts/recruitment";
import { ROUTES } from "@/lib/config/routes";
import { matchesSearch } from "@/lib/utils/client-filters";
import { downloadCsv } from "@/lib/utils/export-csv";
import { AddCandidateDialog } from "@/apps/recruiter/components/add-candidate-dialog";
import { features } from "@/lib/config/features";

const ENDPOINT = "GET /candidates";

/**
 * CSV shape, defined once.
 *
 * Both the toolbar's export and the selection export use it, so the file a
 * recruiter gets is identical whether they exported the whole filtered list or
 * four rows they ticked.
 */
const EXPORT_COLUMNS = [
  { header: "First name", value: (c: Candidate) => c.firstName },
  { header: "Last name", value: (c: Candidate) => c.lastName },
  { header: "Email", value: (c: Candidate) => c.email },
  { header: "Phone", value: (c: Candidate) => c.phone },
  { header: "Headline", value: (c: Candidate) => c.headline },
  { header: "Location", value: (c: Candidate) => c.location },
  { header: "Status", value: (c: Candidate) => c.status },
  { header: "Match score", value: (c: Candidate) => c.matchScore },
  { header: "Experience (yrs)", value: (c: Candidate) => c.experienceYears },
  { header: "Work auth", value: (c: Candidate) => c.workAuthorization },
  { header: "Source", value: (c: Candidate) => c.source },
  { header: "Skills", value: (c: Candidate) => c.skills.join("; ") },
];

const STATUS_OPTIONS = [
  { value: "NEW", label: "New" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "REJECTED", label: "Rejected" },
] as const;

const SOURCE_OPTIONS = [
  { value: "LINKEDIN", label: "LinkedIn" },
  { value: "DICE", label: "Dice" },
  { value: "MONSTER", label: "Monster" },
  { value: "INTERNAL", label: "Internal DB" },
  { value: "REFERRAL", label: "Referral" },
] as const;

const AUTH_OPTIONS = [
  { value: "CITIZEN", label: "Citizen" },
  { value: "PERMANENT_RESIDENT", label: "Green card" },
  { value: "H1B", label: "H1B" },
  { value: "OPT", label: "OPT" },
  { value: "TN", label: "TN" },
] as const;

export function CandidatesView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Seeded from `?q=` so the topbar's global search lands here with its term.
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [source, setSource] = useState(searchParams.get("source") ?? "");
  const [authorization, setAuthorization] = useState(searchParams.get("auth") ?? "");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  /*
   * Filter state lives in the URL.
   *
   * The screen already read `?q=` on mount but never wrote anything back, so a
   * filtered list could not be bookmarked, reloaded, or pasted to a colleague —
   * refreshing silently dropped you back to the unfiltered table. Writing the
   * state back makes the view addressable, which is what a recruiter working
   * across several requirements actually needs.
   *
   * `replace`, not `push`: typing into a search box should not fill the back
   * button with one entry per keystroke. `scroll: false` keeps the viewport
   * still while the list narrows underneath.
   */
  useEffect(() => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (status) params.set("status", status);
    if (source) params.set("source", source);
    if (authorization) params.set("auth", authorization);

    const next = params.toString();
    if (next === searchParams.toString()) return;

    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [search, status, source, authorization, pathname, router, searchParams]);

  // status, source and workAuthorization are real backend filters; free-text
  // search is not modelled by the API, so it narrows the loaded rows locally.
  const query = useQuery({
    queryKey: recruitmentKeys.candidates({ status, source, workAuthorization: authorization }),
    queryFn: () => candidatesService.list({ status, source, workAuthorization: authorization }),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter((row) =>
        matchesSearch(row, search, [
          "firstName",
          "lastName",
          "email",
          "headline",
          "location",
          "skills",
        ]),
      ),
    [query.data, search],
  );

  const view = { ...query, data: filtered };

  return (
    <>
      <PageHeader
        title="Candidates"
        description="Every candidate sourced, parsed, and scored against your requirements."
        actions={
          <>
            <Button
              variant="ghost"
              size="md"
              disabled={filtered.length === 0}
              onClick={() => {
                downloadCsv("candidates", filtered, EXPORT_COLUMNS);
                toast.success(
                  `Exported ${filtered.length} ${filtered.length === 1 ? "candidate" : "candidates"}`,
                );
              }}
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() =>
                toast.info("AI sourcing is not connected yet", {
                  description:
                    "The sourcing agent will search LinkedIn, Dice and Monster and import matches here.",
                })
              }
              title={
                features.aiSourcing
                  ? "Run AI sourcing"
                  : "AI sourcing becomes available once the agent service is connected"
              }
            >
              <Sparkles aria-hidden="true" />
              <span className="hidden sm:inline">Run AI sourcing</span>
            </Button>
            <AddCandidateDialog />
          </>
        }
      />

      <div className="space-y-4">
        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by name, skill or email…"
          filters={[
            {
              id: "status",
              label: "Status",
              options: STATUS_OPTIONS,
              value: status,
              onChange: setStatus,
            },
            {
              id: "source",
              label: "Source",
              options: SOURCE_OPTIONS,
              value: source,
              onChange: setSource,
            },
            {
              id: "auth",
              label: "Work auth",
              options: AUTH_OPTIONS,
              value: authorization,
              onChange: setAuthorization,
            },
          ]}
        />

        <DataTable
          columns={CANDIDATE_COLUMNS}
          query={view}
          resource="Candidates"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          // Rows open the candidate's own record. DataTable gives the row
          // role="button", a tab stop, and Enter/Space handling, and the
          // checkbox cell stops propagation so ticking never navigates.
          onRowClick={(row) => router.push(ROUTES.recruiter.candidateDetail(row.id))}
          emptyTitle="No candidates yet"
          emptyDescription="Sourced and uploaded candidates will appear here once matching runs."
          selection={{
            selected,
            onChange: setSelected,
            /*
             * Export is the only bulk action offered, because it is the only
             * one the system can actually perform. The service layer exposes
             * `list` and `getById` for candidates and no status mutation at
             * all — the sole transition endpoint belongs to pipeline cards.
             *
             * A "Shortlist selected" or "Reject selected" button would look
             * right and do nothing, so it is not here. It arrives when the
             * endpoint does.
             */
            actions: (ids) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const chosen = filtered.filter((row) => ids.has(row.id));
                  downloadCsv("candidates-selected", chosen, EXPORT_COLUMNS);
                  toast.success(
                    `Exported ${chosen.length} ${chosen.length === 1 ? "candidate" : "candidates"}`,
                  );
                }}
              >
                <Download aria-hidden="true" />
                Export selected
              </Button>
            ),
          }}
        />
      </div>
    </>
  );
}
