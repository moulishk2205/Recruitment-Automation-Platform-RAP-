"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";

import { cn } from "@/lib/utils/cn";

import { NONE, type Dimension, type Group } from "./model";

/* ------------------------------------------------------------------------- */
/* Colour: one fixed colour per vendor, so a vendor looks the same everywhere */
/* ------------------------------------------------------------------------- */

export function vendorFill(vendors: readonly string[], vendor: string): string {
  const slot = vendors.indexOf(vendor);
  return slot >= 0 && slot < 8 ? `var(--series-${slot + 1})` : "var(--series-none)";
}

export function Swatch({ fill, className }: { fill: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)}
      style={{ background: fill }}
    />
  );
}

/** Colour key: every swatch carries the vendor's name and count. */
export function VendorLegend({
  vendors,
  counts,
}: {
  vendors: readonly string[];
  counts: ReadonlyMap<string, number>;
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Colour key: vendor / partner">
      {vendors
        .filter((v) => (counts.get(v) ?? 0) > 0)
        .map((v) => (
          <li key={v} className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <Swatch fill={vendorFill(vendors, v)} />
            <span className="text-foreground">{v}</span>
            <span className="tabular-nums">{(counts.get(v) ?? 0).toLocaleString()}</span>
          </li>
        ))}
    </ul>
  );
}

/* ------------------------------------------------------------------------- */
/* Bar chart for the selected tab, each bar split by vendor                   */
/* ------------------------------------------------------------------------- */

interface Row {
  key: string;
  label: string;
  total: number;
  [vendor: string]: string | number;
}

const MAX_BARS = 15;

function ChartTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload as Row;
  const parts = payload.filter((p) => Number(p.value) > 0).slice().reverse();
  return (
    <div className="bg-popover text-popover-foreground border-border min-w-44 rounded-[var(--radius-md)] border px-3 py-2 text-xs shadow-[var(--shadow-md)]">
      <p className="text-foreground mb-1 font-semibold">{row.label}</p>
      <p className="text-muted-foreground mb-1.5">
        <span className="text-foreground font-semibold tabular-nums">{row.total.toLocaleString()}</span>{" "}
        submission{row.total === 1 ? "" : "s"}
      </p>
      {parts.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <Swatch fill={String(p.color)} />
            {String(p.dataKey)}
          </span>
          <span className="tabular-nums">{Number(p.value).toLocaleString()}</span>
        </p>
      ))}
      <p className="text-muted-foreground mt-1.5 border-t pt-1.5">Click to filter to this</p>
    </div>
  );
}

export function BreakdownChart({
  groups,
  dim,
  vendors,
  onPick,
}: {
  groups: readonly Group[];
  dim: Dimension;
  /** Every vendor in a fixed order (from all records), so colours never shift. */
  vendors: readonly string[];
  onPick: (key: string) => void;
}) {
  const temporal = Boolean(dim.temporal);
  const named = groups.filter((g) => g.key !== NONE);
  const visible = named.slice(0, MAX_BARS);
  const hidden = named.length - visible.length;

  const rows: Row[] = useMemo(
    () =>
      visible.map((g) => {
        const row: Row = { key: g.key, label: g.label, total: g.count };
        for (const r of g.records) row[r.vendor] = ((row[r.vendor] as number | undefined) ?? 0) + 1;
        return row;
      }),
    [visible],
  );
  const present = vendors.filter((v) => rows.some((row) => Number(row[v] ?? 0) > 0));

  const height = temporal ? 260 : Math.max(140, visible.length * 32 + 36);
  const onClick = (state: { activePayload?: { payload: Row }[] } | null) => {
    const key = state?.activePayload?.[0]?.payload.key;
    if (key) onPick(key);
  };

  const bars = present.map((v, i) => (
    <Bar
      key={v}
      dataKey={v}
      stackId="s"
      fill={vendorFill(vendors, v)}
      // A thin surface line keeps neighbouring segments apart.
      stroke="var(--card)"
      strokeWidth={1}
      radius={i === present.length - 1 ? (temporal ? [4, 4, 0, 0] : [0, 4, 4, 0]) : 0}
      maxBarSize={temporal ? 72 : 22}
      isAnimationActive={false}
      className="cursor-pointer"
    />
  ));

  const axisTick = { fill: "var(--muted-foreground)", fontSize: 11 };

  return (
    <div>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          {temporal ? (
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: -12 }} onClick={onClick}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={{ ...axisTick, fontSize: 12 }} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={axisTick} />
              <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltip />} />
              {bars}
            </BarChart>
          ) : (
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} onClick={onClick}>
              <CartesianGrid horizontal={false} stroke="var(--border)" />
              <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={axisTick} />
              <YAxis
                type="category"
                dataKey="label"
                width={200}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--foreground)", fontSize: 12 }}
                tickFormatter={(v: string) => (v.length > 30 ? `${v.slice(0, 29)}…` : v)}
              />
              <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltip />} />
              {bars}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      {hidden > 0 ? (
        <p className="type-caption mt-2">
          Top {MAX_BARS} of {named.length.toLocaleString()} {dim.plural}. Every one is in the list below.
        </p>
      ) : null}
    </div>
  );
}
