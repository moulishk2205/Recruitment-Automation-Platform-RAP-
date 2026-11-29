import { cn } from "@/lib/utils/cn";

/**
 * Shimmer placeholder used while data loads.
 *
 * Always reserve the same footprint as the real content so nothing jumps when
 * the data arrives.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("bg-muted animate-pulse rounded-md", className)}
      aria-hidden="true"
      {...props}
    />
  );
}
