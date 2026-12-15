"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { cn } from "@/lib/utils/cn";

/**
 * A panel that slides in from the right edge.
 *
 * Built on the same Radix dialog as `Dialog`, so focus is trapped, Escape
 * closes it and the page behind is inert. The difference is spatial: a modal
 * replaces what you were looking at, a sheet sits beside it, which is what a
 * reviewer moving down a list needs.
 *
 * The scrim is deliberately light (not the modal's 60%): the list behind is
 * context the recruiter is still using, not something to hide.
 */
const Sheet = DialogPrimitive.Root;
const SheetClose = DialogPrimitive.Close;
const SheetTitle = DialogPrimitive.Title;
const SheetDescription = DialogPrimitive.Description;

const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay
      className={cn(
        "fixed inset-0 z-50 bg-[rgba(10,15,28,0.18)] dark:bg-black/40",
        "data-[state=open]:animate-in data-[state=open]:fade-in-0",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
        "duration-[var(--duration-slow)] ease-[var(--ease-out)]",
      )}
    />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "bg-card fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-[30rem] flex-col border-l",
        "shadow-[-24px_0_48px_-24px_rgba(15,23,42,0.22)] outline-none",
        "overscroll-contain",
        // Enter on the drawer curve: fast out of the edge, long settle.
        // Exit is shorter than enter: leaving should never make anyone wait.
        "data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=open]:duration-[300ms]",
        "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=closed]:duration-[200ms]",
        "ease-[var(--ease-drawer)] motion-reduce:data-[state=open]:slide-in-from-right-0 motion-reduce:data-[state=closed]:slide-out-to-right-0",
        className,
      )}
      {...props}
    >
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = "SheetContent";

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle };
