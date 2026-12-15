"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BackendPendingState } from "@/components/states/backend-pending-state";
import { ErrorState } from "@/components/states/error-state";
import { EmptyState } from "@/components/states/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { isBackendPending } from "@/lib/api/errors";

export interface DataColumn<TRow> {
  id: string;
  header: string;
  /** Rendered per row once data exists. */
  cell: (row: TRow) => ReactNode;
  className?: string;
  /** Hidden below the lg breakpoint to keep narrow viewports readable. */
  hideOnMobile?: boolean;
  /**
   * Makes the header a sort control. Supply the raw value to order by — the
   * rendered cell is usually JSX and cannot be compared.
   *
   * This sorts the rows already loaded in the client. It is not a server sort:
   * once the list endpoints accept an order parameter, this becomes the
   * control surface for it without the header markup changing.
   */
  sortValue?: (row: TRow) => string | number | null;
  /** Right-aligns the header and cells. Use for numeric columns. */
  numeric?: boolean;
}

type SortDirection = "asc" | "desc";

/** Orders two present (non-null) values. */
function comparePresent(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Compares two sort values in a given direction, always sinking nulls.
 *
 * A candidate with no match score has not scored zero — the matching engine has
 * not run for them. "Unknown" is not a rank, so those rows sit last whichever
 * way the column is sorted.
 *
 * That requirement is why direction is applied here rather than by reversing
 * the sorted array afterwards. Reversing looks equivalent and is not: it also
 * flips the nulls, so descending by match score led with every unscored
 * candidate — presenting the rows the engine knew least about as the strongest
 * matches on the screen. Negating only the present-value comparison keeps the
 * nulls pinned to the bottom in both directions.
 */
function compareValues(
  a: string | number | null,
  b: string | number | null,
  direction: SortDirection,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const result = comparePresent(a, b);
  return direction === "desc" ? -result : result;
}

export interface DataTableProps<TRow> {
  columns: readonly DataColumn<TRow>[];
  query: Pick<
    UseQueryResult<readonly TRow[]>,
    "data" | "error" | "isPending" | "isError" | "isSuccess" | "refetch"
  >;
  /** Describes the rows, used by the pending/empty states. */
  resource: string;
  endpoint: string;
  emptyTitle?: string;
  emptyDescription?: string;
  rowKey: (row: TRow) => string;
  onRowClick?: (row: TRow) => void;
  className?: string;
  /**
   * Turns on row selection. The parent owns the selected set so it can drive
   * whatever real action it has available — this component never assumes one
   * exists.
   */
  selection?: {
    selected: ReadonlySet<string>;
    onChange: (next: ReadonlySet<string>) => void;
    /** Rendered in place of the result count while anything is selected. */
    actions?: (selected: ReadonlySet<string>) => ReactNode;
  };
  /**
   * Groups rows under labelled bands while the table is in its default
   * order. A recruiter reads a shortlist as "the strong ones, then the rest",
   * so the bands say where one ends. Sorting by a column turns grouping off:
   * the recruiter has asked for a different order, and bands would fight it.
   */
  groups?: {
    of: (row: TRow) => string;
    /** Band ids in display order, with their labels. */
    order: readonly { id: string; label: string }[];
  };
  /** Row currently open elsewhere (a side panel); marked and kept in view. */
  activeRowKey?: string | null;
  /** Shown beside the result count, e.g. what data is missing for every row. */
  footnote?: ReactNode;
  /**
   * Reports row keys in the order they are drawn (after sorting and banding),
   * so a side panel can step through the list exactly as the recruiter sees it.
   */
  onRowsOrdered?: (keys: readonly string[]) => void;
}

/**
 * List-view table.
 *
 * The column headers, pagination, and surrounding chrome always render — only
 * the body swaps between loading, pending, error, empty, and rows. That is the
 * point: the layout a recruiter will use is fully present today, and wiring the
 * endpoint later changes the body alone.
 */
export function DataTable<TRow>({
  columns,
  query,
  resource,
  endpoint,
  emptyTitle,
  emptyDescription,
  rowKey,
  onRowClick,
  className,
  selection,
  groups,
  activeRowKey,
  footnote,
  onRowsOrdered,
}: DataTableProps<TRow>) {
  const [sort, setSort] = useState<{ id: string; direction: SortDirection } | null>(null);

  const colSpan = columns.length + (selection ? 1 : 0);

  const rows = useMemo(() => {
    const base = query.data ?? [];
    if (!sort) {
      if (!groups) return base;
      // Stable: rows keep the server's order inside each band.
      const rank = new Map(groups.order.map((g, i) => [g.id, i]));
      return [...base].sort(
        (a, b) => (rank.get(groups.of(a)) ?? 99) - (rank.get(groups.of(b)) ?? 99),
      );
    }

    const column = columns.find((c) => c.id === sort.id);
    if (!column?.sortValue) return base;

    // Copy before sorting: the array belongs to the query cache, and sorting it
    // in place would mutate cached data and desync other readers.
    return [...base].sort((a, b) =>
      compareValues(column.sortValue!(a), column.sortValue!(b), sort.direction),
    );
  }, [query.data, sort, columns, groups]);

  useEffect(() => {
    onRowsOrdered?.(rows.map(rowKey));
    // rowKey and the callback are treated as stable; the order is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  function toggleSort(id: string) {
    setSort((current) => {
      if (current?.id !== id) return { id, direction: "asc" };
      // asc → desc → unsorted. The third press restores the server's own
      // ordering, which is otherwise unreachable once you have sorted.
      if (current.direction === "asc") return { id, direction: "desc" };
      return null;
    });
  }

  const allKeys = rows.map(rowKey);
  const allSelected = allKeys.length > 0 && allKeys.every((k) => selection?.selected.has(k));
  const someSelected = allKeys.some((k) => selection?.selected.has(k)) && !allSelected;

  function toggleAll() {
    if (!selection) return;
    selection.onChange(allSelected ? new Set() : new Set(allKeys));
  }

  function toggleRow(key: string) {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selection.onChange(next);
  }

  function renderBody() {
    if (query.isPending) {
      return Array.from({ length: 6 }).map((_, rowIndex) => (
        <TableRow key={`skeleton-${rowIndex}`}>
          {columns.map((column) => (
            <TableCell
              key={column.id}
              className={cn(column.hideOnMobile && "hidden lg:table-cell")}
            >
              <Skeleton className="h-3.5 w-full max-w-[10rem]" />
            </TableCell>
          ))}
        </TableRow>
      ));
    }

    if (query.isError) {
      return (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={colSpan} className="p-0">
            {isBackendPending(query.error) ? (
              <BackendPendingState resource={resource} endpoint={endpoint} />
            ) : (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            )}
          </TableCell>
        </TableRow>
      );
    }

    if (rows.length === 0) {
      return (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={colSpan} className="p-0">
            <EmptyState
              title={emptyTitle ?? `No ${resource.toLowerCase()} yet`}
              description={emptyDescription}
            />
          </TableCell>
        </TableRow>
      );
    }

    const banded = groups && !sort;
    const bandCounts = new Map<string, number>();
    if (banded) {
      for (const row of rows) {
        const id = groups.of(row);
        bandCounts.set(id, (bandCounts.get(id) ?? 0) + 1);
      }
    }

    return rows.flatMap((row, index) => {
      const key = rowKey(row);
      const isSelected = selection?.selected.has(key) ?? false;
      const isActive = activeRowKey === key;
      const band = banded ? groups.of(row) : null;
      const startsBand = banded && (index === 0 || groups.of(rows[index - 1]!) !== band);
      const bandLabel = band ? groups?.order.find((g) => g.id === band)?.label ?? band : null;

      const header =
        startsBand && bandLabel ? (
          <TableRow key={`band-${band}`} className="hover:bg-transparent">
            <TableCell
              colSpan={colSpan}
              className="bg-[var(--band)] py-2 text-xs"
              // A band label is a heading for the rows beneath it, not data.
              role="rowheader"
            >
              <span className="text-foreground font-semibold">{bandLabel}</span>
              <span className="text-muted-foreground ml-2 tabular-nums">
                {bandCounts.get(band!) ?? 0}
              </span>
            </TableCell>
          </TableRow>
        ) : null;

      const body = (
        <TableRow
          key={key}
          aria-current={isActive ? "true" : undefined}
          data-state={isSelected ? "selected" : undefined}
          onClick={onRowClick ? () => onRowClick(row) : undefined}
          // A clickable row is a control, so it has to be reachable and
          // operable from the keyboard. Without this the entire list is
          // mouse-only — the row responds to a click and to nothing else.
          role={onRowClick ? "button" : undefined}
          tabIndex={onRowClick ? 0 : undefined}
          onKeyDown={
            onRowClick
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onRowClick(row);
                  }
                }
              : undefined
          }
          className={cn(
            onRowClick && "press-subtle cursor-pointer",
            // The row open in the side panel. An inset bar on the leading edge
            // rather than a fill, so it never competes with selection.
            isActive && "bg-[var(--row-hover)] shadow-[inset_2px_0_0_var(--primary)]",
          )}
          ref={
            isActive
              ? (el: HTMLTableRowElement | null) => el?.scrollIntoView({ block: "nearest" })
              : undefined
          }
        >
          {selection ? (
            <TableCell
              className="w-10 pr-0"
              // The checkbox lives inside a row that may itself be clickable.
              // Without this, ticking a box would also open the record.
              onClick={(event) => event.stopPropagation()}
            >
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => toggleRow(key)}
                className="accent-primary size-4 cursor-pointer align-middle"
                aria-label={`Select row ${key}`}
              />
            </TableCell>
          ) : null}

          {columns.map((column) => (
            <TableCell
              key={column.id}
              className={cn(
                column.className,
                column.numeric && "text-right tabular-nums",
                column.hideOnMobile && "hidden lg:table-cell",
              )}
            >
              {column.cell(row)}
            </TableCell>
          ))}
        </TableRow>
      );

      return header ? [header, body] : [body];
    });
  }

  return (
    <div className={cn("border-border bg-card rounded-lg border", className)}>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {selection ? (
              <TableHead className="w-10 pr-0">
                <input
                  type="checkbox"
                  checked={allSelected}
                  // Partial selection is a third state, not "unchecked". Only
                  // the DOM property can express it, so it is set via ref.
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={toggleAll}
                  disabled={allKeys.length === 0}
                  className="accent-primary size-4 cursor-pointer align-middle disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={allSelected ? "Clear selection" : "Select all rows"}
                />
              </TableHead>
            ) : null}

            {columns.map((column) => {
              const sortable = Boolean(column.sortValue);
              const active = sort?.id === column.id;
              const SortIcon = !active ? ChevronsUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;

              return (
                <TableHead
                  key={column.id}
                  className={cn(
                    column.className,
                    column.numeric && "text-right",
                    column.hideOnMobile && "hidden lg:table-cell",
                  )}
                  // Announces the current order to assistive tech rather than
                  // leaving the arrow as a visual-only cue.
                  aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(column.id)}
                      className={cn(
                        "group inline-flex cursor-pointer items-center gap-1.5",
                        "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                        "hover:text-foreground focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                        column.numeric && "flex-row-reverse",
                        active && "text-foreground",
                      )}
                    >
                      {column.header}
                      <SortIcon
                        className={cn(
                          "size-3.5 shrink-0",
                          // The unsorted affordance stays quiet until the
                          // header is hovered or focused — nine columns each
                          // advertising a sort arrow is visual noise.
                          active ? "opacity-100" : "opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    column.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>{renderBody()}</TableBody>
      </Table>

      {/* Footer: result count, or the selection bar. It sticks to the bottom
          of the viewport while rows are selected, so the bulk actions are in
          reach after ticking a row halfway down a long shortlist. The disabled
          Previous/Next buttons that sat here are gone: no list endpoint reports
          totals, so they could never be pressed. */}
      <div
        className={cn(
          "border-border flex flex-col gap-3 rounded-b-lg border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
          selection && selection.selected.size > 0 &&
            "bg-card/95 sticky bottom-0 z-10 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)] backdrop-blur-sm",
        )}
      >
        {/* The footer doubles as the selection bar. A separate floating action
            bar would cover rows and add a surface that only exists sometimes;
            the count is already here and is exactly what selection changes. */}
        {selection && selection.selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-foreground text-xs font-medium tabular-nums">
              {selection.selected.size} selected
            </p>
            <button
              type="button"
              onClick={() => selection.onChange(new Set())}
              className="text-muted-foreground hover:text-foreground focus-visible:outline-ring cursor-pointer text-xs underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Clear
            </button>
            {selection.actions?.(selection.selected)}
          </div>
        ) : (
          <p className="text-muted-foreground text-xs tabular-nums">
            {query.isSuccess
              ? `${rows.length.toLocaleString()} ${rows.length === 1 ? "result" : "results"}`
              : "Loading results"}
          </p>
        )}
        {footnote ? <div className="type-caption sm:text-right">{footnote}</div> : null}
      </div>
    </div>
  );
}
