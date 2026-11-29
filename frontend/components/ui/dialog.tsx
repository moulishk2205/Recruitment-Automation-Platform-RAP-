"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils/cn";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { size?: "md" | "lg" | "xl" }
>(({ className, children, size = "lg", ...props }, ref) => (
  <DialogPrimitive.Portal>
    {/* The scrim fades with the panel so the two read as one surface arriving,
        not a dim followed by a dialog. */}
    <DialogPrimitive.Overlay
      className={cn(
        "fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]",
        "data-[state=open]:animate-in data-[state=open]:fade-in-0",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
        "duration-[var(--duration-slow)] ease-[var(--ease-out)]",
      )}
    />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "bg-card fixed top-1/2 left-1/2 z-50 flex max-h-[min(92dvh,52rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border shadow-xl",
        // Was a pure opacity fade — the panel materialised out of nothing with
        // no sense of arriving. It now scales from 0.96, which is the smallest
        // scale that still reads as a physical approach.
        //
        // Centre origin is deliberate and is the one exemption to the
        // scale-from-your-trigger rule: a modal is not anchored to the control
        // that opened it, it takes over the viewport, so it belongs to the
        // screen's centre rather than to a button somewhere off to the side.
        "origin-center",
        "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-96",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-96",
        "duration-[var(--duration-slow)] ease-[var(--ease-out)]",
        size === "md" && "max-w-md",
        size === "lg" && "max-w-2xl",
        size === "xl" && "max-w-4xl",
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close
        className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring absolute top-4 right-4 cursor-pointer rounded-md p-1.5 transition-colors focus-visible:outline-2"
        aria-label="Close"
      >
        <X className="size-4" aria-hidden="true" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

/**
 * Form wrapper for dialogs. **Use this instead of a raw `<form>`.**
 *
 * A plain `<form>` between DialogContent and DialogBody silently breaks
 * scrolling. DialogContent is a height-capped flex column, but a block-level
 * `<form>` does not participate in that layout, so DialogBody's
 * `flex-1 min-h-0 overflow-y-auto` has no height to resolve against: the body
 * grows to its natural height and the footer — carrying the submit button — is
 * pushed past the viewport with no way to scroll to it.
 *
 * Making the form itself a `flex min-h-0 flex-1 flex-col` keeps the chain
 * intact from the dialog shell down to the scroll region.
 */
function DialogForm({ className, ...props }: React.FormHTMLAttributes<HTMLFormElement>) {
  return <form className={cn("flex min-h-0 flex-1 flex-col", className)} {...props} />;
}

function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("shrink-0 space-y-1 border-b p-5 pr-12", className)} {...props} />;
}

/** Scrollable middle region — keep long forms here so the footer stays visible. */
function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("min-h-0 flex-1 scrollbar-thin overflow-y-auto p-5", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t p-4",
        className,
      )}
      {...props}
    />
  );
}

const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-heading text-lg font-semibold", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-muted-foreground text-sm", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogForm,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
