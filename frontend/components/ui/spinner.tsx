import { cn } from "@/lib/utils/cn";

export interface SpinnerProps extends React.SVGAttributes<SVGSVGElement> {
  /** Matches the Button size ramp so a spinner never outgrows its label. */
  size?: "xs" | "sm" | "md";
  /** Describes what is loading. Omit inside a control that already says so. */
  label?: string;
}

const SIZES = {
  xs: "size-3",
  sm: "size-4",
  md: "size-6",
} as const;

/**
 * The one spinner.
 *
 * The app previously ran two: a hand-tuned 720ms SVG on the login button and
 * Tailwind's default `animate-spin` (1s) everywhere else — visibly different
 * speeds for the same idea. 720ms is the keeper: a faster spinner makes a load
 * feel shorter than a slower one over the identical wait, and the login button
 * was the surface someone had actually tuned by eye.
 *
 * `linear` is correct here and is the rare case where it is. A spinner is
 * continuous motion with no start or end to ease into; easing it would make it
 * appear to stall twice per revolution.
 *
 * Not reduced-motion gated: a spinner *is* the information. Freezing it would
 * leave a static shape claiming that nothing is happening. It is small,
 * local, and non-vestibular, which is the class of motion the preference is
 * meant to keep.
 */
export function Spinner({ size = "sm", label, className, ...props }: SpinnerProps) {
  return (
    <>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn("spin-smooth shrink-0", SIZES[size], className)}
        aria-hidden="true"
        {...props}
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </>
  );
}
