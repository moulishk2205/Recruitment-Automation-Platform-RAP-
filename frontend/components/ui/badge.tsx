import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils/cn";
import { STATUS_PRESENTATION, type CandidateStatus } from "@/lib/config/brand";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "bg-muted text-muted-foreground ring-1 ring-inset ring-border",
        primary: "bg-primary/10 text-primary",
        success: "bg-success/10 text-success",
        warning: "bg-warning/15 text-brand-amber",
        danger: "bg-destructive/10 text-destructive",
        info: "bg-info/10 text-info",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/**
 * Status pill for the recruitment lifecycle.
 *
 * Pairs the brand status colour with a dot so state is never communicated by
 * colour alone (WCAG 1.4.1).
 */
export function StatusBadge({
  status,
  className,
}: {
  status: CandidateStatus;
  className?: string;
}) {
  const presentation = STATUS_PRESENTATION[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        presentation.badge,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", presentation.dot)} aria-hidden="true" />
      {presentation.label}
    </span>
  );
}

export { badgeVariants };
