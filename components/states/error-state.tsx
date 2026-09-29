"use client";

import {
  AlertTriangle,
  Clock,
  Lock,
  RefreshCw,
  SearchX,
  ServerCrash,
  WifiOff,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { isApiError, toErrorTitle, toUserMessage } from "@/lib/api/errors";

/**
 * The icon carries the same information as the heading, for the recruiter who
 * scans the shape of a panel before reading it. A dropped connection and a
 * permissions refusal should not both be a yellow warning triangle.
 */
function iconFor(error: unknown): LucideIcon {
  if (!isApiError(error)) return AlertTriangle;

  switch (error.kind) {
    case "network":
      return WifiOff;
    case "timeout":
      return Clock;
    case "unauthorized":
    case "forbidden":
      return Lock;
    case "not_found":
      return SearchX;
    case "server":
      return ServerCrash;
    default:
      return AlertTriangle;
  }
}

/**
 * Not every failure is a fault. A missing permission is the system working
 * correctly, and painting it in destructive red trains people to read red as
 * noise — so it takes the muted treatment and keeps red for things that
 * actually broke.
 */
function isFault(error: unknown): boolean {
  if (!isApiError(error)) return true;
  return error.kind !== "forbidden" && error.kind !== "not_found";
}

export interface ErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  className?: string;
  dense?: boolean;
  /** Overrides the message derived from the error. */
  title?: string;
}

/**
 * Shown when a request fails for a reason the user might act on.
 *
 * Surfaces the trace id when the backend supplies one so support can correlate
 * a report with server logs.
 */
export function ErrorState({ error, onRetry, className, dense = false, title }: ErrorStateProps) {
  const message = toUserMessage(error);
  const traceId = isApiError(error) ? error.traceId : undefined;
  const retryable = isApiError(error) ? error.isRetryable : true;
  const Icon = iconFor(error);
  const fault = isFault(error);

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center",
        dense ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded-full",
          fault ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
          dense ? "size-10" : "size-14",
        )}
      >
        <Icon className={dense ? "size-5" : "size-6"} aria-hidden="true" />
      </div>

      <div className="space-y-1">
        <p className="font-heading text-foreground font-semibold">
          {title ?? toErrorTitle(error)}
        </p>
        <p className="text-muted-foreground mx-auto max-w-sm text-sm">{message}</p>
        {traceId ? (
          <p className="text-muted-foreground/70 pt-1 font-mono text-xs">Trace: {traceId}</p>
        ) : null}
      </div>

      {onRetry && retryable ? (
        <Button size="sm" variant="secondary" onClick={onRetry} className="mt-2">
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
