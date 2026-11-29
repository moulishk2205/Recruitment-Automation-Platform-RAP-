import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";

import { cn } from "@/lib/utils/cn";

export interface StatTileProps {
  icon: LucideIcon;
  label: string;
  value: number | string;
  /** Percentage change vs the previous period; null hides the trend. */
  changePercent?: number | null;
  /** Short supporting line, e.g. "+2 today". */
  detail?: string;
  /** Glass treatment — dashboard only. List screens keep solid surfaces. */
  glass?: boolean;
  className?: string;
}

/**
 * A KPI tile that actually says something.
 *
 * A bare number and a label is a readout; adding an icon, a delta and a
 * supporting line makes it a signal a recruiter can act on. Trend colour is
 * paired with an arrow so direction never depends on colour alone.
 */
export function StatTile({
  icon: Icon,
  label,
  value,
  changePercent,
  detail,
  glass = false,
  className,
}: StatTileProps) {
  const hasTrend = changePercent !== null && changePercent !== undefined;
  const up = hasTrend && changePercent >= 0;
  const Trend = up ? TrendingUp : TrendingDown;

  return (
    <div
      className={cn(
        "lift rounded-lg p-5",
        glass ? "glass-card" : "border-border bg-card border shadow-[var(--shadow-sm)]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>

        {hasTrend ? (
          <span
            className={cn(
              "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
              up ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
            )}
          >
            <Trend className="size-3" aria-hidden="true" />
            {Math.abs(changePercent)}%
            <span className="sr-only">{up ? "increase" : "decrease"} on previous period</span>
          </span>
        ) : null}
      </div>

      <p className="type-label mt-3">{label}</p>
      {/* type-metric carries tabular figures, so a KPI that ticks up does not
          shuffle the characters beside it. */}
      <p className="type-metric text-foreground">{value}</p>
      {detail ? <p className="text-muted-foreground mt-0.5 text-xs">{detail}</p> : null}
    </div>
  );
}
