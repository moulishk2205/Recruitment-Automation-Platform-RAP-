import { PlugZap } from "lucide-react";

import { cn } from "@/lib/utils/cn";

export interface BackendPendingStateProps {
  /** Human-readable name of the data this screen expects, e.g. "Requirements". */
  resource: string;
  /** The REST route this will call once the backend ships, e.g. "GET /requirements". */
  endpoint?: string;
  className?: string;
  dense?: boolean;
}

/**
 * Shown when a screen is fully built but its backend endpoint does not exist yet.
 *
 * This is the honest state for the current phase of the project: the UI is
 * real, the contract is defined, and only the server is missing. It is
 * deliberately distinct from an error — nothing has failed — and from an empty
 * state, which would falsely imply the backend answered with no data.
 */
export function BackendPendingState({
  resource,
  endpoint,
  className,
  dense = false,
}: BackendPendingStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        dense ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <div
        className={cn(
          "bg-primary/10 text-primary flex items-center justify-center rounded-full",
          dense ? "size-10" : "size-14",
        )}
      >
        <PlugZap className={dense ? "size-5" : "size-6"} aria-hidden="true" />
      </div>

      <div className="space-y-1">
        <p className="font-heading text-foreground font-semibold">Awaiting backend</p>
        <p className="text-muted-foreground mx-auto max-w-md text-sm">
          {resource} will appear here once the API is connected. The interface and data contract are
          already in place.
        </p>
        {endpoint ? (
          <p className="pt-1">
            <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-xs">
              {endpoint}
            </code>
          </p>
        ) : null}
      </div>
    </div>
  );
}
