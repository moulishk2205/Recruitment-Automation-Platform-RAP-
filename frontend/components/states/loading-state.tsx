import { cn } from "@/lib/utils/cn";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Skeleton shapes that mirror the layouts they stand in for, so swapping in
 * real data causes no reflow.
 */

export function LoadingRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="border-border flex items-center gap-3 rounded-lg border p-3">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
      <span className="sr-only">Loading content…</span>
    </div>
  );
}

export function LoadingCards({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div
      className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-4", className)}
      role="status"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="border-border bg-card space-y-3 rounded-lg border p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-3 w-28" />
        </div>
      ))}
      <span className="sr-only">Loading content…</span>
    </div>
  );
}

export function LoadingChart({ className }: { className?: string }) {
  return (
    <div
      className={cn("flex h-64 items-end gap-2 p-4", className)}
      role="status"
      aria-label="Loading chart"
    >
      {[45, 70, 55, 85, 60, 40, 75].map((h, i) => (
        <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
      ))}
      <span className="sr-only">Loading chart…</span>
    </div>
  );
}

export function LoadingTable({
  rows = 8,
  columns = 5,
  className,
}: {
  rows?: number;
  columns?: number;
  className?: string;
}) {
  return (
    <div className={cn("w-full", className)} role="status" aria-label="Loading table">
      <div className="border-border flex gap-4 border-b px-4 py-3">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="border-border flex gap-4 border-b px-4 py-3.5">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton key={c} className="h-3.5 flex-1" />
          ))}
        </div>
      ))}
      <span className="sr-only">Loading table…</span>
    </div>
  );
}
