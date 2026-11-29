"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils/cn";
import { Spinner } from "@/components/ui/spinner";

/**
 * Button variants follow the brand sheet §07 button hierarchy:
 * Primary (gold fill) · Secondary (teal outline) · Tertiary · Text.
 */
const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md",
    "font-medium cursor-pointer",
    // Exact properties, never `all`. `transition-colors` alone was also a live
    // bug on the primary variant: it carried a hover translate that was not in
    // the transition list, so the lift snapped instead of easing.
    "transition-[background-color,border-color,color,box-shadow,transform]",
    "duration-[var(--duration-fast)] ease-[var(--ease-out)]",
    // Press feedback for every variant, defined once in globals.css. This is
    // the single highest-frequency interaction in the product and it was
    // previously present on exactly one button in the whole app.
    "press",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    "disabled:pointer-events-none disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
  ].join(" "),
  {
    variants: {
      variant: {
        // The hover lift is gone. A button that floats off the page on hover is
        // decoration, it was ungated so it stuck on touch, and it fought the
        // press scale — the element rose and shrank at the same time. Fill and
        // shadow carry hover; the press carries feedback.
        primary:
          "bg-accent text-accent-foreground hover:bg-accent-hover shadow-[var(--shadow-xs)] hover:shadow-[var(--shadow-sm)]",
        secondary:
          "border border-primary bg-transparent text-primary hover:bg-primary hover:text-primary-foreground",
        tertiary: "bg-secondary text-secondary-foreground hover:bg-muted",
        ghost: "bg-transparent text-foreground hover:bg-muted",
        // `text` is a link in button clothing: no box to press, so no press
        // scale — shrinking a bare word reads as a glitch, not a button.
        text: "bg-transparent text-primary underline-offset-4 hover:underline p-0 h-auto press-none",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-[var(--shadow-xs)]",
        outline: "border border-border bg-surface text-foreground hover:bg-muted",
      },
      size: {
        sm: "h-8 px-3 text-xs [&_svg]:size-4",
        // 40px — comfortably above the 44px touch target once padding is counted
        // on touch devices, and the default for dense dashboard toolbars.
        md: "h-10 px-4 text-sm [&_svg]:size-[18px]",
        lg: "h-11 px-6 text-base [&_svg]:size-5",
        icon: "size-10 [&_svg]:size-[18px]",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shows a spinner and blocks interaction while an async action is in flight. */
  loading?: boolean;
  loadingText?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingText,
      children,
      disabled,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";

    // `asChild` forwards to a single child element, so the spinner markup we
    // would inject cannot be added without breaking that contract.
    if (asChild) {
      return (
        <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props}>
          {children}
        </Comp>
      );
    }

    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled ?? loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading ? <Spinner size={size === "sm" ? "xs" : "sm"} /> : null}
        {loading && loadingText ? loadingText : children}
      </button>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
