import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  /** Secondary, lower-emphasis action (e.g. "Import instead"). */
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
  /** Compact rendering for use inside a card or table body. */
  dense?: boolean;
}

/**
 * Shown when a request succeeds but returns nothing.
 *
 * Distinct from ErrorState (something broke) and BackendPendingState (not
 * wired up yet) — conflating the three is what makes empty dashboards feel
 * broken.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  secondaryAction,
  className,
  dense = false,
}: EmptyStateProps) {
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
          "bg-muted text-muted-foreground flex items-center justify-center rounded-full",
          dense ? "size-10" : "size-14",
        )}
      >
        <Icon className={dense ? "size-5" : "size-6"} aria-hidden="true" />
      </div>

      <div className="space-y-1">
        <p className="font-heading text-foreground font-semibold">{title}</p>
        {description ? (
          <p className="text-muted-foreground mx-auto max-w-sm text-sm">{description}</p>
        ) : null}
      </div>

      {action || secondaryAction ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action ? (
            <Button size="sm" onClick={action.onClick}>
              {action.label}
            </Button>
          ) : null}
          {secondaryAction ? (
            <Button size="sm" variant="ghost" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
