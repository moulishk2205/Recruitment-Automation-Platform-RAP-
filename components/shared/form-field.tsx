import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";
import { Label } from "@/components/ui/label";

export interface FormFieldProps {
  /** Must match the `id` of the control rendered as a child. */
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Label + control + error/hint, wired for assistive tech.
 *
 * Controls inside should carry `id={id}`, `invalid={Boolean(error)}` and
 * `aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}`.
 */
export function FormField({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} required={required}>
        {label}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-destructive text-xs">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
