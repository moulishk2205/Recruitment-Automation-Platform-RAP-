"use client";

import { cn } from "@/lib/utils/cn";

export type SubmitPhase = "idle" | "submitting" | "success";

export interface MorphSubmitProps {
  phase: SubmitPhase;
  label: string;
  /** Announced to assistive tech while the request is in flight. */
  pendingLabel?: string;
  className?: string;
}

/**
 * Submit control that morphs between three states rather than swapping.
 *
 * idle       full-width pill, label visible
 * submitting contracts to a 44px circle, label fades, spinner scales up
 * success    spinner gives way to a checkmark that draws itself
 *
 * The element is never unmounted, so the browser animates one continuous box:
 * width, radius and shadow interpolate while the contents cross-fade. Width is
 * animated on a wrapper (not the button) so the button's own transform stays
 * free for the press effect and stays on the compositor.
 */
export function MorphSubmit({
  phase,
  label,
  pendingLabel = "Signing in",
  className,
}: MorphSubmitProps) {
  const busy = phase !== "idle";

  return (
    <div className={cn("flex justify-center", className)}>
      <div
        className={cn(
          "transition-[width] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
          busy ? "w-11" : "w-full",
        )}
      >
        <button
          type="submit"
          disabled={busy}
          aria-live="polite"
          aria-label={busy ? pendingLabel : undefined}
          className={cn(
            "relative grid h-11 w-full place-items-center overflow-hidden",
            "font-medium transition-[border-radius,background-color,box-shadow,transform]",
            "duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
            "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
            "will-change-transform",
            busy
              ? "rounded-full"
              : "cursor-pointer rounded-[var(--radius-md)] active:scale-[0.985] active:shadow-[var(--shadow-xs)]",
            phase === "success"
              ? "bg-success text-white shadow-[var(--shadow-lg)]"
              : "bg-accent text-accent-foreground hover:bg-accent-hover shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)]",
          )}
        >
          {/* Label — fades and shrinks slightly so it recedes rather than vanishing. */}
          <span
            aria-hidden={busy}
            className={cn(
              "col-start-1 row-start-1 transition-all duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              busy ? "scale-95 opacity-0" : "scale-100 opacity-100",
            )}
          >
            {label}
          </span>

          {/* Spinner — grows from the centre of the button, keeping them connected. */}
          <span
            aria-hidden="true"
            className={cn(
              "col-start-1 row-start-1 transition-all duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              phase === "submitting" ? "scale-100 opacity-100 delay-100" : "scale-50 opacity-0",
            )}
          >
            <svg className="spin-smooth size-5" viewBox="0 0 24 24" fill="none">
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                strokeOpacity="0.25"
                strokeWidth="2.5"
              />
              <path
                d="M21 12a9 9 0 0 0-9-9"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </span>

          {/* Checkmark — the spinner's replacement, drawn stroke-first. */}
          <span
            aria-hidden="true"
            className={cn(
              "col-start-1 row-start-1 transition-all duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              phase === "success" ? "scale-100 opacity-100 delay-75" : "scale-50 opacity-0",
            )}
          >
            <svg className="size-6" viewBox="0 0 24 24" fill="none">
              <path
                d="M5 12.5 10 17.5 19 7.5"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={phase === "success" ? "draw-check" : undefined}
              />
            </svg>
          </span>
        </button>
      </div>
    </div>
  );
}
