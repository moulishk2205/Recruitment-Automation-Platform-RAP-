"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils/cn";

export interface FloatingFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  /** Renders the success tick once the field is valid. */
  valid?: boolean;
  /** Right-hand control (e.g. the password reveal toggle). */
  adornment?: React.ReactNode;
}

/**
 * Input with a floating label.
 *
 * **Deliberately CSS-only.** An earlier version tracked focus in React state,
 * which broke: `register()` spreads its own `onChange`/`onBlur`/`ref` onto this
 * component, and keeping our handlers, RHF's handlers and the float state in
 * sync was fragile — the label silently stopped floating. `:focus-within` and
 * `:placeholder-shown` derive the same thing from the DOM with no state to
 * desynchronise, and they keep working no matter what a parent form library
 * does with the props.
 *
 * The label animates on `transform` alone (never `top`/`font-size`), so it stays
 * on the compositor and holds 60fps. `origin-left` keeps it anchored as it
 * shrinks, so it reads as one object moving rather than a swap.
 *
 * The input carries `placeholder=" "` — a single space — because
 * `:placeholder-shown` is what tells us the field is empty.
 */
export const FloatingField = React.forwardRef<HTMLInputElement, FloatingFieldProps>(
  ({ id, label, error, valid, adornment, className, ...props }, ref) => (
    <div className={className}>
      <div
        className={cn(
          "ff-field relative rounded-2xl border bg-white/70 dark:bg-white/[0.04]",
          error
            ? "border-destructive shadow-[0_0_0_4px_color-mix(in_oklab,var(--destructive)_12%,transparent)]"
            : cn(
                "border-input/70 shadow-[var(--shadow-xs)]",
                "focus-within:border-primary",
                "focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_14%,transparent),var(--shadow-md)]",
              ),
        )}
      >
        <input
          {...props}
          ref={ref}
          id={id}
          placeholder=" "
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(
            "ff-input peer h-14 w-full rounded-2xl bg-transparent px-4 pt-5 pb-1.5 text-base outline-none md:text-sm",
            adornment || valid ? "pr-12" : "pr-4",
          )}
        />

        {/* Floated by default; drops back only while empty AND unfocused. */}
        <label
          htmlFor={id}
          className={cn(
            "ff-label pointer-events-none absolute top-1/2 left-4 origin-left text-sm",
            error ? "text-destructive" : "text-muted-foreground peer-focus:text-primary",
          )}
        >
          {label}
        </label>

        <div className="absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1">
          {/* Tick scales in from the centre; never occupies layout space. */}
          <span
            aria-hidden="true"
            className={cn(
              "text-success flex items-center justify-center",
              "transition-all duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              valid ? "scale-100 opacity-100" : "scale-50 opacity-0",
            )}
          >
            <Check className="size-4" />
          </span>
          {adornment}
        </div>
      </div>

      {/* Error text grows into place rather than jumping the layout. */}
      <div
        className={cn(
          "grid transition-all duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
          error ? "mt-1.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <p id={`${id}-error`} className="text-destructive overflow-hidden px-1 text-xs">
          {error}
        </p>
      </div>
    </div>
  ),
);
FloatingField.displayName = "FloatingField";
