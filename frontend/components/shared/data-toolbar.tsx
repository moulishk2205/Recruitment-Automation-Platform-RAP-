"use client";

import type { ReactNode } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Select, type SelectOption } from "@/components/ui/select";

export interface ToolbarFilter {
  id: string;
  label: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
}

export interface DataToolbarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: readonly ToolbarFilter[];
  /** Right-aligned actions (export, column visibility, etc.). */
  actions?: ReactNode;
  className?: string;
}

/**
 * Search + filter bar shared by every list view.
 *
 * Filters operate on client state today and become query parameters once the
 * list endpoints exist — the control surface does not change.
 */
export function DataToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search…",
  filters = [],
  actions,
  className,
}: DataToolbarProps) {
  const activeFilters = filters.filter((filter) => filter.value !== "");
  const hasActive = activeFilters.length > 0 || searchValue !== "";

  function clearAll() {
    onSearchChange("");
    for (const filter of filters) filter.onChange("");
  }

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative lg:max-w-xs lg:min-w-[16rem] lg:flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className={cn(
              "border-input bg-surface h-9 w-full rounded-md border pr-3 pl-9",
              "placeholder:text-muted-foreground text-base md:text-sm",
              "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-0",
            )}
          />
        </div>

        {filters.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal
              className="text-muted-foreground hidden size-4 shrink-0 lg:block"
              aria-hidden="true"
            />
            {filters.map((filter) => (
              <Select
                key={filter.id}
                aria-label={filter.label}
                placeholder={filter.label}
                options={filter.options}
                value={filter.value}
                onChange={(event) => filter.onChange(event.target.value)}
                className="w-auto min-w-[9rem]"
              />
            ))}
          </div>
        ) : null}

        {actions ? (
          // Wraps rather than overflowing when a screen carries several actions.
          <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:justify-end">
            {actions}
          </div>
        ) : null}
      </div>

      {hasActive ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-xs">Active:</span>
          {searchValue ? (
            <FilterChip label={`“${searchValue}”`} onClear={() => onSearchChange("")} />
          ) : null}
          {activeFilters.map((filter) => (
            <FilterChip
              key={filter.id}
              label={`${filter.label}: ${
                filter.options.find((o) => o.value === filter.value)?.label ?? filter.value
              }`}
              onClear={() => filter.onChange("")}
            />
          ))}
          <Button variant="text" size="sm" onClick={clearAll} className="text-xs">
            Clear all
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="bg-muted text-foreground inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs">
      {label}
      <button
        type="button"
        onClick={onClear}
        className="text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
        aria-label={`Remove filter ${label}`}
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </span>
  );
}
