import type { SubmissionHistoryRecord } from "@/lib/api/contracts/admin";

/**
 * Pure model for the Requirement Database (RDB) screen. Six ways to look at the
 * data and nothing more: vendor / partner, end client, year, state, city and
 * job title. No React here, so it is cheap to recompute on every change.
 *
 * `null` from the API means "the sheet did not record it". It stays its own
 * bucket (NONE) so it can be counted, and it is never folded into a real value.
 */

export type HistoryRecord = SubmissionHistoryRecord;

/** Filter/group key for a missing value. */
export const NONE = "__none__";

export type DimensionId = "client" | "vendor" | "year" | "state" | "city" | "jobTitle";

export interface Dimension {
  id: DimensionId;
  label: string;
  /** Plural noun for counts ("12 clients"). */
  plural: string;
  key: (r: HistoryRecord) => string | null;
  noneLabel: string;
  /** Years read left to right in time order; everything else ranks by count. */
  temporal?: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Light tidy-up so "sr .Net Azure Developer" and "Sr .Net Azure Developer" group. */
export function normalizeTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** In the order they appear on screen. */
export const DIMENSIONS: readonly Dimension[] = [
  {
    id: "client",
    label: "End client",
    plural: "end clients",
    key: (r) => r.client,
    noneLabel: "Not recorded",
  },
  {
    id: "vendor",
    label: "Vendor / partner",
    plural: "vendors",
    key: (r) => r.vendor,
    noneLabel: "Not recorded",
  },
  {
    id: "year",
    label: "Year",
    plural: "years",
    key: (r) => r.submittedOn?.slice(0, 4) ?? null,
    noneLabel: "No date in sheet",
    temporal: true,
  },
  {
    id: "state",
    label: "State",
    plural: "states",
    key: (r) => r.state ?? (r.country === "Canada" ? "Canada" : null),
    noneLabel: "Remote / not stated",
  },
  {
    id: "city",
    label: "City",
    plural: "cities",
    key: (r) => r.city,
    noneLabel: "Remote / not stated",
  },
  {
    id: "jobTitle",
    label: "Job title",
    plural: "job titles",
    key: (r) => normalizeTitle(r.jobTitle),
    noneLabel: "Not recorded",
  },
];

export const DIMENSION_BY_ID = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d])) as Record<
  DimensionId,
  Dimension
>;

export function keyOf(dim: Dimension, r: HistoryRecord): string {
  return dim.key(r) ?? NONE;
}

export function labelOf(dim: Dimension, key: string): string {
  return key === NONE ? dim.noneLabel : key;
}

/* ------------------------------------------------------------------------- */
/* Filters                                                                   */
/* ------------------------------------------------------------------------- */

export interface Filters {
  /** One selected key per dropdown; absent = all. */
  values: Partial<Record<Exclude<DimensionId, "jobTitle">, string>>;
  /** Free text matched against the job title. */
  jobTitle: string;
}

export const EMPTY_FILTERS: Filters = { values: {}, jobTitle: "" };

export function hasFilters(f: Filters): boolean {
  return Object.values(f.values).some(Boolean) || f.jobTitle.trim() !== "";
}

/** Records passing every filter, optionally ignoring one dropdown (for its own counts). */
export function applyFilters(
  records: readonly HistoryRecord[],
  filters: Filters,
  except?: DimensionId,
): HistoryRecord[] {
  const active = (Object.entries(filters.values) as [DimensionId, string][]).filter(
    ([id, v]) => v && id !== except,
  );
  const terms = filters.jobTitle.toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((r) => {
    for (const [id, value] of active) {
      if (keyOf(DIMENSION_BY_ID[id], r) !== value) return false;
    }
    if (terms.length && except !== "jobTitle") {
      const title = r.jobTitle.toLowerCase();
      if (!terms.every((t) => title.includes(t))) return false;
    }
    return true;
  });
}

/* ------------------------------------------------------------------------- */
/* Grouping                                                                  */
/* ------------------------------------------------------------------------- */

export interface Group {
  key: string;
  label: string;
  records: HistoryRecord[];
  count: number;
}

/** Group records by a dimension. The "not recorded" bucket always goes last. */
export function groupBy(records: readonly HistoryRecord[], dim: Dimension): Group[] {
  const map = new Map<string, HistoryRecord[]>();
  for (const r of records) {
    const k = keyOf(dim, r);
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  }
  const groups = [...map.entries()].map(([key, recs]) => ({
    key,
    label: labelOf(dim, key),
    records: recs,
    count: recs.length,
  }));
  groups.sort((a, b) => {
    if (a.key === NONE) return 1;
    if (b.key === NONE) return -1;
    if (dim.temporal) return a.key.localeCompare(b.key);
    return b.count - a.count || a.label.localeCompare(b.label);
  });
  return groups;
}

/** Dropdown options, narrowed by the other filters, with counts; A–Z except years. */
export function options(
  records: readonly HistoryRecord[],
  filters: Filters,
  dim: Dimension,
): { value: string; label: string; count: number }[] {
  const groups = groupBy(applyFilters(records, filters, dim.id), dim);
  if (!dim.temporal) {
    groups.sort((a, b) =>
      a.key === NONE ? 1 : b.key === NONE ? -1 : a.label.localeCompare(b.label),
    );
  }
  return groups.map((g) => ({ value: g.key, label: g.label, count: g.count }));
}

export function dateSpan(records: readonly HistoryRecord[]): { first: string; last: string } | null {
  let first: string | null = null;
  let last: string | null = null;
  for (const r of records) {
    if (!r.submittedOn) continue;
    if (!first || r.submittedOn < first) first = r.submittedOn;
    if (!last || r.submittedOn > last) last = r.submittedOn;
  }
  return first && last ? { first, last } : null;
}

export function distinctCount(records: readonly HistoryRecord[], dim: Dimension): number {
  const set = new Set<string>();
  for (const r of records) {
    const k = dim.key(r);
    if (k != null) set.add(k);
  }
  return set.size;
}
