import { isBefore, isToday, parseISO, startOfDay, subDays, subMonths } from "date-fns";

/**
 * Filtering the backend does not (yet) do.
 *
 * Two gaps are covered here, both documented in docs/10-backend-integration.md:
 *
 *  1. **Free-text search.** No list endpoint declares a `search` parameter, and
 *     NestJS runs with `whitelist: true`, so sending one is silently discarded.
 *     Rather than ship a search box that does nothing, we filter the loaded rows
 *     locally. This only searches what the current page returned — once the
 *     backend implements `search`, move it server-side and delete this.
 *
 *  2. **Interview time scope.** `GET /interviews?status=` is the interview
 *     *state* enum; Upcoming/Today/Past is a time window the API does not model.
 */

/** Case-insensitive substring match across the given fields of a row. */
export function matchesSearch<T>(row: T, term: string, fields: readonly (keyof T)[]): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;

  return fields.some((field) => {
    const value = row[field];
    if (value == null) return false;
    if (Array.isArray(value)) {
      return value.some((entry) => String(entry).toLowerCase().includes(needle));
    }
    return String(value).toLowerCase().includes(needle);
  });
}

export type InterviewScope = "upcoming" | "today" | "past";

/** Narrow interviews to a time window relative to now. */
export function matchesInterviewScope(scheduledAt: string, scope: InterviewScope): boolean {
  const when = parseISO(scheduledAt);
  if (Number.isNaN(when.getTime())) return false;

  switch (scope) {
    case "today":
      return isToday(when);
    case "past":
      return isBefore(when, new Date()) && !isToday(when);
    case "upcoming":
      return !isBefore(when, new Date()) || isToday(when);
  }
}

export type ReportRange = "7d" | "30d" | "90d" | "12m";

/**
 * Convert a reporting preset into the ISO-8601 instant the analytics endpoint
 * requires. Sending the raw preset (`"30d"`) fails `@IsISO8601()` with a 400.
 *
 * The result is truncated to the start of the day so that repeated calls within
 * a session return an identical string. That matters because this value becomes
 * part of a TanStack Query key: a millisecond-precision timestamp would produce
 * a new key on every render and drive an unbounded refetch loop (observed in
 * practice as the API returning 429). Callers should still memoise on `range`.
 */
export function rangeToIsoFrom(range: ReportRange): string {
  const today = startOfDay(new Date());
  switch (range) {
    case "7d":
      return subDays(today, 7).toISOString();
    case "30d":
      return subDays(today, 30).toISOString();
    case "90d":
      return subDays(today, 90).toISOString();
    case "12m":
      return subMonths(today, 12).toISOString();
  }
}
