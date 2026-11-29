/**
 * Client-side CSV export.
 *
 * Exports exactly what the user is currently looking at — the rows after
 * filtering — which is what "Export" means on a filtered table. There is no
 * export endpoint for these collections, and generating the file locally avoids
 * a round-trip for data the browser already holds.
 *
 * (`POST /analytics/exports` exists for scheduled analytics exports; it is a
 * different feature and not a substitute for this.)
 */

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

/** RFC 4180: wrap in quotes and double any embedded quote. */
function escapeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const head = columns.map((c) => escapeCell(c.header)).join(",");
  const body = rows.map((row) => columns.map((c) => escapeCell(c.value(row))).join(","));
  return [head, ...body].join("\r\n");
}

/** Trigger a browser download of `rows` as `<filename>-YYYY-MM-DD.csv`. */
export function downloadCsv<T>(
  filename: string,
  rows: readonly T[],
  columns: readonly CsvColumn<T>[],
): void {
  // A BOM keeps Excel from mangling non-ASCII names.
  const blob = new Blob(["﻿", toCsv(rows, columns)], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);

  link.href = url;
  link.download = `${filename}-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
