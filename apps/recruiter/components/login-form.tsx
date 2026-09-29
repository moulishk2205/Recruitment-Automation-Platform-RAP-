"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff } from "lucide-react";

import { FloatingField } from "@/components/auth/floating-field";
import { MorphSubmit, type SubmitPhase } from "@/components/auth/morph-submit";
import { DevPreviewEntry } from "@/components/auth/dev-preview-entry";
import { useAuth } from "@/hooks/use-auth";
import { loginRequestSchema, type LoginRequest } from "@/lib/api/services/auth.service";
import { isApiError, isBackendPending, toUserMessage } from "@/lib/api/errors";
import { ROUTES } from "@/lib/config/routes";
import { cn } from "@/lib/utils/cn";

/** Time the success state is held so the checkmark can draw before we navigate. */
const SUCCESS_HOLD_MS = 760;

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [backendPending, setBackendPending] = useState(false);
  const [phase, setPhase] = useState<SubmitPhase>("idle");

  // Navigation is deferred through a timer; clear it if we unmount first.
  const handoff = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (handoff.current) clearTimeout(handoff.current);
    },
    [],
  );

  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting, touchedFields },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });

  const email = watch("email");
  const password = watch("password");

  async function onSubmit(values: LoginRequest) {
    setFormError(null);
    setBackendPending(false);
    setPhase("submitting");

    try {
      await login(values);

      // Hold the success state briefly so the spinner→checkmark morph and the
      // card hand-off can play. The route change happens at the end of it, so
      // the dashboard grows out of the card rather than replacing it.
      setPhase("success");
      const next = searchParams.get("next");
      const target = next && next.startsWith("/") ? next : ROUTES.recruiter.dashboard;
      handoff.current = setTimeout(() => router.replace(target), SUCCESS_HOLD_MS);
    } catch (error) {
      setPhase("idle");

      if (isBackendPending(error)) {
        setBackendPending(true);
        return;
      }

      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field === "email" || issue.field === "password") {
            setError(issue.field, { message: issue.message });
          }
        }
        return;
      }

      setFormError(toUserMessage(error));
    }
  }

  const busy = isSubmitting || phase !== "idle";

  return (
    <div
      className={cn(
        "space-y-7 transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        phase === "submitting" && "card-authenticating",
        phase === "success" && "card-handoff",
      )}
    >
      <header
        className="enter-rise space-y-2"
        style={{ "--enter-delay": "60ms" } as React.CSSProperties}
      >
        <h1 className="font-heading text-3xl font-extrabold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground text-sm">Sign in to your RAP workspace to continue.</p>
      </header>

      {backendPending ? (
        <div
          role="status"
          className="border-primary/25 bg-primary/5 flex gap-3 rounded-2xl border p-3.5 text-sm"
        >
          <AlertCircle className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="text-muted-foreground">
            Authentication isn&apos;t connected yet. This form is wired to{" "}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">POST /auth/login</code>{" "}
            and will work as soon as the backend is available.
          </p>
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 enter-fade flex gap-3 rounded-2xl border p-3.5 text-sm"
        >
          <AlertCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="text-foreground">{formError}</p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="enter-fade" style={{ "--enter-delay": "180ms" } as React.CSSProperties}>
          <FloatingField
            id="email"
            type="email"
            label="Work email"
            autoComplete="email"
            error={errors.email?.message}
            valid={Boolean(touchedFields.email) && !errors.email && email.length > 0}
            {...register("email")}
          />
        </div>

        <div className="enter-fade" style={{ "--enter-delay": "260ms" } as React.CSSProperties}>
          <FloatingField
            id="password"
            type={showPassword ? "text" : "password"}
            label="Password"
            autoComplete="current-password"
            error={errors.password?.message}
            valid={Boolean(touchedFields.password) && !errors.password && password.length > 0}
            adornment={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="text-muted-foreground hover:text-foreground cursor-pointer rounded-md p-1 transition-colors"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            }
            {...register("password")}
          />
        </div>

        <div
          className="enter-fade flex items-center justify-between"
          style={{ "--enter-delay": "320ms" } as React.CSSProperties}
        >
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary size-4 cursor-pointer rounded"
              {...register("rememberMe")}
            />
            <span className="text-muted-foreground">Keep me signed in</span>
          </label>
          <Link
            href={ROUTES.forgotPassword}
            className="text-primary text-sm font-medium transition-colors hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <div
          className="enter-fade pt-1"
          style={{ "--enter-delay": "400ms" } as React.CSSProperties}
        >
          <MorphSubmit
            phase={busy && phase === "idle" ? "submitting" : phase}
            label="Sign in"
            pendingLabel="Signing in"
          />
        </div>
      </form>

      {/* Development-only shortcut; removed entirely from production builds. */}
      <div className="enter-fade" style={{ "--enter-delay": "480ms" } as React.CSSProperties}>
        <DevPreviewEntry />
      </div>

      <p
        className="enter-fade text-muted-foreground text-center text-xs"
        style={{ "--enter-delay": "540ms" } as React.CSSProperties}
      >
        Protected by enterprise SSO and multi-factor authentication.
      </p>
    </div>
  );
}
