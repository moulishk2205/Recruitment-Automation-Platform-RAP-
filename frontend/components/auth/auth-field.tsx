"use client";

import * as React from "react";
import { CircleAlert } from "lucide-react";

import { cn } from "@/lib/utils/cn";

export interface AuthFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  error?: string;
  /** Sits on the label row, right-aligned (e.g. "Forgot password?"). */
  labelAside?: React.ReactNode;
  /** Right-hand control inside the field (e.g. the password reveal toggle). */
  adornment?: React.ReactNode;
  /** Quiet line under the field when there is no error (e.g. the Caps Lock hint). */
  hint?: React.ReactNode;
}

/**
 * Sign-in field with the label above the input.
 *
 * Replaces the floating label on the sign-in screen: a label that stays put is
 * the convention on enterprise sign-in pages, reads instantly when a password
 * manager has already filled the field, and leaves room for an aside on the
 * label row. Error text sits under the field and is wired to it with
 * aria-describedby, so a screen reader hears it when focus lands there.
 */
export const AuthField = React.forwardRef<HTMLInputElement, AuthFieldProps>(
  ({ id, label, error, labelAside, adornment, hint, className, ...props }, ref) => {
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

    return (
      <div className={cn("space-y-1.5", className)}>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="text-foreground text-sm font-medium">
            {label}
          </label>
          {labelAside}
        </div>

        <div className="relative">
          <input
            {...props}
            ref={ref}
            id={id}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={describedBy}
            className={cn(
              "auth-input bg-background text-foreground h-11 w-full rounded-[var(--radius-md)] border px-3.5 text-base md:text-sm",
              "placeholder:text-muted-foreground/70 outline-none",
              adornment ? "pr-11" : undefined,
              error
                ? "border-destructive shadow-[0_0_0_3px_color-mix(in_oklab,var(--destructive)_14%,transparent)]"
                : "border-input hover:border-[color-mix(in_oklab,var(--input)_60%,var(--foreground))] focus:border-primary focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_18%,transparent)]",
            )}
          />
          {adornment ? (
            <div className="absolute inset-y-0 right-1.5 flex items-center">{adornment}</div>
          ) : null}
        </div>

        {error ? (
          <p
            id={`${id}-error`}
            className="text-destructive enter-fade flex items-center gap-1.5 text-[0.8125rem]"
          >
            <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        ) : hint ? (
          <div id={`${id}-hint`}>{hint}</div>
        ) : null}
      </div>
    );
  },
);
AuthField.displayName = "AuthField";
