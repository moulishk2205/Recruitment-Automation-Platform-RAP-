"use client";

import { useState } from "react";

import { cn } from "@/lib/utils/cn";

export interface OtpInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Fires once when the sixth digit lands, so the code submits itself. */
  onComplete?: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  length?: number;
}

/**
 * Verification-code entry shown as six cells, backed by ONE real input.
 *
 * A row of six separate inputs breaks paste, breaks the OS "fill code from
 * Messages" suggestion and makes screen readers announce six fields. One
 * transparent input stretched over the cells keeps all three working
 * (autocomplete="one-time-code", numeric keyboard on phones); the cells are
 * only a picture of its value.
 */
export function OtpInput({
  id,
  value,
  onChange,
  onComplete,
  invalid,
  disabled,
  describedBy,
  autoFocus,
  length = 6,
}: OtpInputProps) {
  const [focused, setFocused] = useState(false);
  const half = Math.ceil(length / 2);

  const cell = (i: number) => {
    const digit = value[i];
    const active = focused && !disabled && i === Math.min(value.length, length - 1);
    return (
      <div
        key={i}
        className={cn(
          "bg-background grid h-12 place-items-center rounded-[var(--radius-md)] border text-lg font-semibold tabular-nums",
          "transition-[border-color,box-shadow] duration-150",
          invalid
            ? "border-destructive"
            : active
              ? "border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_18%,transparent)]"
              : "border-input",
        )}
      >
        {digit ? (
          <span key={digit + i} className="stage-pop">
            {digit}
          </span>
        ) : active && value.length < length ? (
          <span className="otp-caret bg-foreground h-5 w-px" />
        ) : null}
      </div>
    );
  };

  return (
    <div className="relative">
      <input
        id={id}
        value={value}
        onChange={(event) => {
          const next = event.target.value.replace(/\D/g, "").slice(0, length);
          onChange(next);
          if (next.length === length && value.length !== length) onComplete?.(next);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern={`\\d{${length}}`}
        maxLength={length}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent"
      />
      <div aria-hidden="true" className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-3 gap-2">
          {Array.from({ length: half }, (_, i) => cell(i))}
        </div>
        <span className="bg-border h-px w-2.5 shrink-0" />
        <div className="grid flex-1 grid-cols-3 gap-2">
          {Array.from({ length: length - half }, (_, i) => cell(i + half))}
        </div>
      </div>
    </div>
  );
}
