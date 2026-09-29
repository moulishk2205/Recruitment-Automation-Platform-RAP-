import * as React from "react";

import { cn } from "@/lib/utils/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Renders the error ring and wires aria-invalid for assistive tech. */
  invalid?: boolean;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", invalid, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          "bg-surface flex h-10 w-full rounded-md border px-3 py-2",
          // 16px on mobile prevents iOS from zooming the viewport on focus.
          "text-base md:text-sm",
          "placeholder:text-muted-foreground",
          "transition-colors duration-200",
          "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-0",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "file:border-0 file:bg-transparent file:text-sm file:font-medium",
          invalid ? "border-destructive" : "border-input",
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
