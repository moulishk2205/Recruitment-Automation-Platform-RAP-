"use client";

import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Lock, Search, X } from "lucide-react";

import { Can } from "@/components/auth/can";
import { ForbiddenState } from "@/components/auth/forbidden-state";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { SubmissionHistory } from "@/lib/api/contracts/admin";
import { adminKeys, submissionHistoryService } from "@/lib/api/services/admin.services";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { downloadCsv } from "@/lib/utils/export-csv";
import { cn } from "@/lib/utils/cn";

import { BreakdownChart, VendorLegend } from "./history-charts";
import { GroupedList, RecordsTable } from "./history-tables";
import {
  DIMENSIONS,
  DIMENSION_BY_ID,
  EMPTY_FILTERS,
  applyFilters,
  formatDate,
  groupBy,
  hasFilters,
  normalizeTitle,
  options,
  type DimensionId,
  type Filters,
  type HistoryRecord,
} from "./model";

type DropdownId = Exclude<DimensionId, "jobTitle">;

const ALL_LABEL: Record<DropdownId, string> = {
  client: "All clients",
  vendor: "All vendors",
  year: "All years",
  state: "All states",
  city: "All cities",
};

function Dropdown({
  id,
  records,
  filters,
  onChange,
}: {
  id: DropdownId;
  records: readonly HistoryRecord[];
  filters: Filters;
  onChange: (id: DropdownId, value: string) => void;
}) {
  const dim = DIMENSION_BY_ID[id];
  const opts = useMemo(() => options(records, filters, dim), [records, filters, dim]);
  const value = filters.values[id] ?? "";
  const htmlId = `rdb-${id}`;
  return (
    <div className="min-w-0">
      <label htmlFor={htmlId} className="type-label mb-1 block">
        {dim.label}
      </label>
      <Select
        id={htmlId}
        value={value}
        onChange={(e) => onChange(id, e.target.value)}
        placeholder={ALL_LABEL[id]}
        options={opts.map((o) => ({ value: o.value, label: `${o.label} (${o.count})` }))}
        className={cn(value && "border-primary bg-primary/5 font-medium")}
      />
    </div>
  );
}

function JobTitleSearch({
  records,
  filters,
  onChange,
}: {
  records: readonly HistoryRecord[];
  filters: Filters;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  const titles = useMemo(
    () => [...new Set(applyFilters(records, filters, "jobTitle").map((r) => normalizeTitle(r.jobTitle)))].sort(),
    [records, filters],
  );
  return (
    <div className="min-w-0">
      <label htmlFor="rdb-job-title" className="type-label mb-1 block">
        Job title
      </label>
      <div className="relative">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden="true" />
        <Input
          id="rdb-job-title"
          type="search"
          list={listId}
          value={filters.jobTitle}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type a job title, e.g. Java"
          className={cn("h-9 pl-8", filters.jobTitle && "border-primary bg-primary/5")}
        />
        <datalist id={listId}>
          {titles.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>
    </div>
  );
}

function Panel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card border-border min-w-0 rounded-[var(--radius-lg)] border p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-foreground text-base font-semibold">{title}</h2>
          {description ? <p className="type-caption mt-0.5">{description}</p> : null}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

function Explorer({ data }: { data: SubmissionHistory }) {
  const all = data.records;
  const [showBy, setShowBy] = useState<DimensionId>("client");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);

  const filtered = useMemo(() => applyFilters(all, filters), [all, filters]);
  const dim = DIMENSION_BY_ID[showBy];
  const groups = useMemo(() => groupBy(filtered, dim), [filtered, dim]);
  // Vendor order from ALL records, so a vendor keeps its colour whatever the filters.
  const vendors = useMemo(() => groupBy(all, DIMENSION_BY_ID.vendor).map((g) => g.key), [all]);
  const vendorCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of filtered) m.set(r.vendor, (m.get(r.vendor) ?? 0) + 1);
    return m;
  }, [filtered]);

  const setValue = (id: DropdownId, value: string) =>
    setFilters((f) => {
      const values = { ...f.values };
      if (value) values[id] = value;
      else delete values[id];
      return { ...f, values };
    });

  // Clicking a bar filters by it; a job title fills the search box instead.
  const pick = (key: string) =>
    showBy === "jobTitle" ? setFilters((f) => ({ ...f, jobTitle: key })) : setValue(showBy, key);

  const exportCsv = () =>
    downloadCsv("requirement-database", filtered, [
      { header: "Date", value: (r) => r.submittedOn ?? "" },
      { header: "Job title", value: (r) => r.jobTitle },
      { header: "End client", value: (r) => r.client },
      { header: "Vendor / partner", value: (r) => r.vendor },
      { header: "City", value: (r) => r.city },
      { header: "State", value: (r) => r.state ?? (r.country === "Canada" ? "Canada" : null) },
    ]);

  return (
    <div className="history-viz space-y-6">
      {/* 1. Filters: five dropdowns and one search box. */}
      <div className="bg-card border-border rounded-[var(--radius-lg)] border p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {(["client", "vendor", "year", "state", "city"] as const).map((id) => (
            <Dropdown key={id} id={id} records={all} filters={filters} onChange={setValue} />
          ))}
          <JobTitleSearch
            records={all}
            filters={filters}
            onChange={(jobTitle) => setFilters((f) => ({ ...f, jobTitle }))}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            <span className="font-semibold tabular-nums">{filtered.length.toLocaleString()}</span>
            <span className="text-muted-foreground"> of {all.length.toLocaleString()} submissions</span>
          </p>
          {hasFilters(filters) ? (
            <Button size="sm" variant="outline" onClick={() => setFilters(EMPTY_FILTERS)}>
              <X aria-hidden="true" />
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-card border-border rounded-[var(--radius-lg)] border p-10 text-center">
          <p className="font-medium">Nothing matches these filters.</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setFilters(EMPTY_FILTERS)}>
            Clear filters
          </Button>
        </div>
      ) : (
        <>
          {/* 2. Show by: one choice, six buttons. */}
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Show submissions by">
            <span className="text-foreground mr-1 text-sm font-medium">Show by</span>
            {DIMENSIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={showBy === d.id}
                onClick={() => setShowBy(d.id)}
                className={cn(
                  "focus-visible:outline-ring rounded-full border px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2",
                  showBy === d.id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border bg-card text-foreground hover:bg-muted",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>

          <Panel
            title={`Submissions by ${dim.label.toLowerCase()}`}
            description="Each colour is a vendor / partner. Click a bar to filter to it."
          >
            <div className="mb-4">
              <VendorLegend vendors={vendors} counts={vendorCounts} />
            </div>
            <BreakdownChart groups={groups} dim={dim} vendors={vendors} onPick={pick} />
          </Panel>

          <Panel
            title={`${dim.label} list`}
            description={`${groups.length.toLocaleString()} ${dim.plural}. Click a row to see its submissions.`}
          >
            <GroupedList key={showBy} groups={groups} dim={dim} total={filtered.length} />
          </Panel>

          <Panel
            title="All matching submissions"
            description="Newest first."
            actions={
              <Button size="sm" variant="outline" onClick={exportCsv}>
                <Download aria-hidden="true" />
                Download as Excel (CSV)
              </Button>
            }
          >
            <RecordsTable key={JSON.stringify(filters)} records={filtered} />
          </Panel>
        </>
      )}
    </div>
  );
}

/**
 * Requirement Database (RDB): management view over the client submissions
 * imported from the vendor reports. Admins and owners only; the backend enforces
 * submission_history:view and this page only mirrors it.
 */
export function RequirementDatabaseView() {
  return (
    <Can permission={PERMISSIONS.SUBMISSION_HISTORY_VIEW} fallback={<ForbiddenState />}>
      <RequirementDatabaseContent />
    </Can>
  );
}

function RequirementDatabaseContent() {
  const query = useQuery({
    queryKey: adminKeys.submissionHistory(),
    queryFn: () => submissionHistoryService.get(),
    staleTime: 5 * 60_000,
  });

  return (
    <>
      <PageHeader
        title="Requirement Database (RDB)"
        description="Every requirement we submitted to clients. Pick a filter, or choose how to show the data."
        actions={
          <Badge variant="warning" className="gap-1">
            <Lock className="size-3" aria-hidden="true" />
            Admins &amp; owners only
          </Badge>
        }
      />
      <AsyncContent
        query={query}
        resource="Requirement Database"
        endpoint="GET /admin/submission-history"
        loading={<LoadingCards count={3} />}
      >
        {(data: SubmissionHistory) =>
          data.records.length === 0 ? (
            <div className="bg-card border-border rounded-[var(--radius-lg)] border p-10 text-center">
              <p className="font-medium">No records have been imported yet.</p>
              <p className="type-caption mt-1">
                Import the vendor workbooks with RAP_DB/scripts/import_client_submissions.py.
              </p>
            </div>
          ) : (
            <>
              <p className="type-caption -mt-3 mb-5">
                {data.total.toLocaleString()} submissions
                {data.lastImportedAt ? `, last updated ${formatDate(data.lastImportedAt.slice(0, 10))}` : ""}.
              </p>
              <Explorer data={data} />
            </>
          )
        }
      </AsyncContent>
    </>
  );
}
