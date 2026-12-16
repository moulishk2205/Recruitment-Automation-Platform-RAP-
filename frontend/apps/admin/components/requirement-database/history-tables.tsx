"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

import { NONE, dateSpan, formatDate, type Dimension, type Group, type HistoryRecord } from "./model";

function Missing({ children = "Not recorded" }: { children?: string }) {
  return <span className="text-muted-foreground">{children}</span>;
}

const COLUMNS = ["Date", "Job title", "End client", "Vendor / partner", "City", "State"] as const;

function RecordRow({ r }: { r: HistoryRecord }) {
  return (
    <tr className="border-border hover:bg-muted/50 border-b align-top transition-colors last:border-b-0">
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
        {r.submittedOn ? formatDate(r.submittedOn) : <Missing>No date</Missing>}
      </td>
      <td className="max-w-[320px] px-3 py-2.5">
        <span className="line-clamp-2">{r.jobTitle}</span>
      </td>
      <td className="px-3 py-2.5">{r.client ?? <Missing />}</td>
      <td className="px-3 py-2.5">{r.vendor}</td>
      <td className="px-3 py-2.5">{r.city ?? <Missing>{r.workMode === "Remote" ? "Remote" : "Not stated"}</Missing>}</td>
      <td className="px-3 py-2.5">
        {r.state ?? (r.country === "Canada" ? "Canada" : <Missing>{r.workMode === "Remote" ? "Remote" : "Not stated"}</Missing>)}
      </td>
    </tr>
  );
}

function RecordHead() {
  return (
    <thead>
      <tr className="border-border bg-muted/40 border-b">
        {COLUMNS.map((c) => (
          <th key={c} scope="col" className="type-label px-3 py-2 text-left whitespace-nowrap">
            {c}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/* ------------------------------------------------------------------------- */
/* List: one row per client / vendor / year / state / city / job title        */
/* ------------------------------------------------------------------------- */

const PREVIEW = 25;

export function GroupedList({
  groups,
  dim,
  total,
}: {
  groups: readonly Group[];
  dim: Dimension;
  total: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(1, ...groups.map((g) => g.count));

  return (
    <div className="border-border overflow-x-auto rounded-[var(--radius-lg)] border">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th scope="col" className="type-label px-3 py-2 text-left">{dim.label}</th>
            <th scope="col" className="type-label px-3 py-2 text-right">Submissions</th>
            <th scope="col" className="type-label w-[28%] px-3 py-2 text-left">Share</th>
            <th scope="col" className="type-label px-3 py-2 text-left">First – last date</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const isOpen = open === g.key;
            const span = dateSpan(g.records);
            const share = total ? g.count / total : 0;
            const toggle = () => setOpen(isOpen ? null : g.key);
            return (
              <Fragment key={g.key}>
                <tr
                  className={cn("border-border hover:bg-muted/50 cursor-pointer border-b transition-colors", isOpen && "bg-muted/40")}
                  onClick={toggle}
                >
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="focus-visible:outline-ring flex items-center gap-2 text-left font-medium focus-visible:outline-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle();
                      }}
                    >
                      <ChevronDown
                        className={cn(
                          "text-muted-foreground size-4 shrink-0 transition-transform duration-[var(--duration-fast)]",
                          !isOpen && "-rotate-90",
                        )}
                        aria-hidden="true"
                      />
                      <span className={cn(g.key === NONE && "text-muted-foreground italic")}>{g.label}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{g.count.toLocaleString()}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${(g.count / max) * 100}%`, background: "var(--rap-teal)" }}
                        />
                      </div>
                      <span className="text-muted-foreground w-10 text-right text-xs tabular-nums">
                        {(share * 100).toFixed(share < 0.1 ? 1 : 0)}%
                      </span>
                    </div>
                  </td>
                  <td className="text-muted-foreground px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                    {span
                      ? span.first === span.last
                        ? formatDate(span.first)
                        : `${formatDate(span.first)} – ${formatDate(span.last)}`
                      : "No date"}
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="border-border border-b">
                    <td colSpan={4} className="bg-muted/20 px-3 pt-2 pb-4">
                      <p className="type-caption mb-2">
                        {g.count > PREVIEW
                          ? `Newest ${PREVIEW} of ${g.count.toLocaleString()}. Use the filters above to see them all in the table at the bottom.`
                          : `${g.count.toLocaleString()} submission${g.count === 1 ? "" : "s"}`}
                      </p>
                      <div className="border-border bg-card overflow-x-auto rounded-[var(--radius-md)] border">
                        <table className="w-full text-sm">
                          <RecordHead />
                          <tbody>
                            {g.records.slice(0, PREVIEW).map((r) => (
                              <RecordRow key={r.id} r={r} />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Every matching submission, newest first                                    */
/* ------------------------------------------------------------------------- */

const PAGE = 25;

export function RecordsTable({ records }: { records: readonly HistoryRecord[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(records.length / PAGE));
  const current = Math.min(page, pages - 1);
  const slice = useMemo(() => records.slice(current * PAGE, current * PAGE + PAGE), [records, current]);

  return (
    <div>
      <div className="border-border overflow-x-auto rounded-[var(--radius-lg)] border">
        <table className="w-full min-w-[820px] text-sm">
          <RecordHead />
          <tbody>
            {slice.map((r) => (
              <RecordRow key={r.id} r={r} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="type-caption tabular-nums">
          {`${(current * PAGE + 1).toLocaleString()}–${Math.min(records.length, (current + 1) * PAGE).toLocaleString()} of ${records.length.toLocaleString()}`}
        </p>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="type-caption tabular-nums">
            Page {current + 1} of {pages}
          </span>
          <Button size="sm" variant="ghost" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
