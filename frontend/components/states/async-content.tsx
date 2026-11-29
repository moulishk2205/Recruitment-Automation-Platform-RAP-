"use client";

import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";

import { isBackendPending } from "@/lib/api/errors";
import { ErrorState } from "@/components/states/error-state";
import { BackendPendingState } from "@/components/states/backend-pending-state";

export interface AsyncContentProps<TData> {
  query: Pick<UseQueryResult<TData>, "data" | "error" | "isPending" | "isError" | "refetch">;
  /** Skeleton that mirrors the real content's shape. */
  loading: ReactNode;
  /** Rendered when the request succeeded but produced nothing. */
  empty?: ReactNode;
  /** Describes the data, used by the backend-pending state. */
  resource: string;
  /** Endpoint this screen will call once implemented, e.g. "GET /requirements". */
  endpoint?: string;
  dense?: boolean;
  children: (data: TData) => ReactNode;
}

/**
 * Single decision point for the four states every data-driven view must handle.
 *
 * Order matters: a pending backend is reported before a generic error so the
 * user is told "not built yet" rather than "something broke", and emptiness is
 * only claimed once the request has actually succeeded.
 */
export function AsyncContent<TData>({
  query,
  loading,
  empty,
  resource,
  endpoint,
  dense,
  children,
}: AsyncContentProps<TData>) {
  if (query.isPending) return <>{loading}</>;

  if (query.isError) {
    if (isBackendPending(query.error)) {
      return <BackendPendingState resource={resource} endpoint={endpoint} dense={dense} />;
    }
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} dense={dense} />;
  }

  if (isEmpty(query.data) && empty) return <>{empty}</>;

  return <>{children(query.data as TData)}</>;
}

function isEmpty(data: unknown): boolean {
  if (data == null) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === "object" && "items" in data) {
    const items = (data as { items?: unknown }).items;
    return Array.isArray(items) && items.length === 0;
  }
  return false;
}
