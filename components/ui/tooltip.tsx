"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import { cn } from "@/lib/utils/cn";

/**
 * Tooltips.
 *
 * `@radix-ui/react-tooltip` was already a dependency but had no wrapper, so the
 * product had no tooltip system at all — icon-only controls carried a native
 * `title`, which is uncontrollable, unstyleable, keyboard-invisible, and
 * appears after a browser-chosen delay of about a second.
 *
 * Two timings matter here and Radix models both:
 *
 * - `delayDuration` (400ms) stops tooltips firing on every pointer that merely
 *   crosses a toolbar on its way somewhere else.
 * - `skipDelayDuration` (300ms) is the detail most implementations miss: once
 *   one tooltip has opened, neighbouring triggers open *instantly* for a short
 *   grace window. Paying the delay once per visit to a toolbar rather than once
 *   per button is what makes the whole strip feel fast.
 *
 * A tooltip supplements a label; it never replaces one, and nothing essential
 * may live only in here — it is unreachable on touch.
 */
export function TooltipProvider({
  delayDuration = 400,
  skipDelayDuration = 300,
  ...props
}: React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export const TooltipContent = React.forwardRef<
  React.ComponentRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 6, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        "bg-foreground text-background z-50 max-w-xs rounded-md px-2.5 py-1.5 text-xs font-medium shadow-[var(--shadow-md)]",
        // Grows out of the control it describes rather than out of its own
        // centre. Radix computes this per placement, so a tooltip below a
        // button expands downward from the button's edge.
        "origin-[var(--radix-tooltip-content-transform-origin)]",
        "data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-97",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-97",
        // 125ms: a tooltip is the smallest overlay and the most frequently
        // seen, so it sits at the fast end of the popover budget.
        "duration-[125ms] ease-[var(--ease-out)]",
        className,
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

/**
 * The common case in one element: an icon control that needs a name.
 *
 * Takes the label once and uses it for both the visible tooltip and the
 * accessible name, so the two can never drift apart.
 */
export function IconTooltip({
  label,
  children,
  side = "bottom",
}: {
  label: string;
  children: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}
