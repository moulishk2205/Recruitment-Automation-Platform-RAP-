/**
 * Internal pagination envelope returned by repositories and application
 * services. At the HTTP boundary, list endpoints the frontend consumes serialise
 * `items` as a bare array and surface `total`/`page`/`pageSize` via response
 * headers (X-Total-Count, X-Page, X-Page-Size, X-Total-Pages) — see
 * apps/api PaginationHeaderInterceptor.
 */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function paginate<T>(items: T[], total: number, page: number, pageSize: number): PaginatedResult<T> {
  return { items, total, page, pageSize };
}

/** Paginate an already-materialised array in memory (dev adapters, tests). */
export function paginateArray<T>(all: T[], page: number, pageSize: number): PaginatedResult<T> {
  const start = (page - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    total: all.length,
    page,
    pageSize,
  };
}

export function totalPages(total: number, pageSize: number): number {
  return pageSize > 0 ? Math.ceil(total / pageSize) : 0;
}
