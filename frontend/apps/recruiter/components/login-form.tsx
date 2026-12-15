"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowBigUp, ArrowLeft, Eye, EyeOff } from "lucide-react";

import { AuthField } from "@/components/auth/auth-field";
import { MorphSubmit, type SubmitPhase } from "@/components/auth/morph-submit";
import { OtpInput } from "@/components/auth/otp-input";
import { DevPreviewEntry } from "@/components/auth/dev-preview-entry";
import { useAuth } from "@/hooks/use-auth";
import { loginRequestSchema, type LoginRequest } from "@/lib/api/services/auth.service";
import { isApiError, isBackendPending, toUserMessage } from "@/lib/api/errors";
import { ROUTES } from "@/lib/config/routes";
import { cn } from "@/lib/utils/cn";

/** Time the success state is held so the checkmark can draw before we navigate. */
const SUCCESS_HOLD_MS = 760;

type Step =
  | { readonly kind: "credentials" }
  | { readonly kind: "mfa"; readonly challengeId: string; readonly email: string };

/** Short stagger: the whole form is in place inside ~250ms and usable at once. */
const enter = (ms: number) => ({ "--enter-delay": `${ms}ms` }) as React.CSSProperties;

/**
 * What to tell someone whose sign-in failed. Credential failures stay
 * deliberately vague (which half was wrong is an attacker's question); a
 * lockout says exactly when to retry, because the backend says so.
 */
function signInMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === "INVALID_CREDENTIALS") {
      return "Email or password doesn't match. Check both and try again.";
    }
    if (error.code === "ACCOUNT_LOCKED" && error.message) {
      return error.message;
    }
    if (error.kind === "rate_limited") {
      return "Too many sign-in attempts from here. Wait a minute, then try again.";
    }
  }
  return toUserMessage(error);
}

/** The backend reuses one code for three MFA failures; only the message tells them apart. */
function codeMessage(error: unknown): { text: string; dead: boolean } {
  if (isApiError(error) && error.code === "MFA_INVALID") {
    if (/incorrect/i.test(error.message)) {
      return { text: "That code doesn't match. Check it and try again.", dead: false };
    }
    return {
      text: "This code can't be used any more. Go back and sign in again for a new one.",
      dead: true,
    };
  }
  return { text: toUserMessage(error), dead: false };
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, verifyMfa } = useAuth();

  const [step, setStep] = useState<Step>({ kind: "credentials" });
  const [direction, setDirection] = useState<"forward" | "back" | null>(null);
  const [phase, setPhase] = useState<SubmitPhase>("idle");

  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [resetHelp, setResetHelp] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [backendPending, setBackendPending] = useState(false);

  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<{ text: string; dead: boolean } | null>(null);
  const [shake, setShake] = useState(0);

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
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });

  /** Hold the success morph, then let the dashboard grow out of the card. */
  function finish() {
    setPhase("success");
    const next = searchParams.get("next");
    const target = next && next.startsWith("/") ? next : ROUTES.recruiter.dashboard;
    handoff.current = setTimeout(() => router.replace(target), SUCCESS_HOLD_MS);
  }

  async function onSubmit(values: LoginRequest) {
    setFormError(null);
    setBackendPending(false);
    setPhase("submitting");

    try {
      const outcome = await login(values);
      if (outcome.kind === "mfa") {
        setPhase("idle");
        setCode("");
        setCodeError(null);
        setDirection("forward");
        setStep(outcome);
        return;
      }
      finish();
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

      setFormError(signInMessage(error));
      // Keep the email; put the cursor back in the password to retype it.
      setFocus("password", { shouldSelect: true });
    }
  }

  async function submitCode(value: string) {
    if (step.kind !== "mfa" || phase !== "idle") return;
    if (value.length < 6) {
      setCodeError({ text: "Enter all 6 digits.", dead: false });
      setShake((n) => n + 1);
      return;
    }
    setCodeError(null);
    setPhase("submitting");
    try {
      await verifyMfa(step.challengeId, value);
      finish();
    } catch (error) {
      setPhase("idle");
      setCode("");
      setCodeError(codeMessage(error));
      setShake((n) => n + 1);
    }
  }

  function backToCredentials() {
    setDirection("back");
    setStep({ kind: "credentials" });
    setCode("");
    setCodeError(null);
  }

  const busy = isSubmitting || phase !== "idle";
  const stepClass =
    direction === "forward" ? "auth-step-forward" : direction === "back" ? "auth-step-back" : "";

  return (
    <div
      className={cn(
        "transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        phase === "submitting" && "card-authenticating",
        phase === "success" && "card-handoff",
      )}
    >
      {step.kind === "credentials" ? (
        <div key="credentials" className={cn("space-y-7", stepClass)}>
          <header className="enter-fade space-y-1.5" style={enter(0)}>
            <h1 className="font-heading text-[1.75rem] leading-tight font-semibold tracking-tight">
              Sign in to RAP
            </h1>
            <p className="text-muted-foreground text-sm">
              Pick up your requirements where you left off.
            </p>
          </header>

          {backendPending ? (
            <div
              role="status"
              className="border-primary/25 bg-primary/5 flex gap-3 rounded-[var(--radius-md)] border p-3.5 text-sm"
            >
              <AlertCircle className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="text-muted-foreground">
                Sign-in isn&apos;t connected yet. This form posts to{" "}
                <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">/auth/login</code>{" "}
                and will work once the backend is running.
              </p>
            </div>
          ) : null}

          {formError ? (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 enter-fade flex gap-3 rounded-[var(--radius-md)] border p-3.5 text-sm"
            >
              <AlertCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="text-foreground">{formError}</p>
            </div>
          ) : null}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="enter-fade" style={enter(40)}>
              <AuthField
                id="email"
                type="email"
                label="Work email"
                autoComplete="username"
                placeholder="you@company.com"
                spellCheck={false}
                error={errors.email?.message}
                {...register("email")}
              />
            </div>

            <div className="enter-fade space-y-2" style={enter(80)}>
              <AuthField
                id="password"
                type={showPassword ? "text" : "password"}
                label="Password"
                autoComplete="current-password"
                error={errors.password?.message}
                onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                labelAside={
                  <button
                    type="button"
                    onClick={() => setResetHelp((open) => !open)}
                    aria-expanded={resetHelp}
                    aria-controls="reset-help"
                    className="text-primary rounded-sm text-[0.8125rem] font-medium hover:underline"
                  >
                    Forgot password?
                  </button>
                }
                adornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-muted-foreground hover:text-foreground grid size-8 cursor-pointer place-items-center rounded-md transition-colors"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                }
                hint={
                  capsLock ? (
                    <p className="text-foreground/80 enter-fade flex items-center gap-1.5 text-[0.8125rem]">
                      <ArrowBigUp className="text-warning size-4" aria-hidden="true" />
                      Caps Lock is on
                    </p>
                  ) : undefined
                }
                {...register("password")}
              />

              {/* Self-service reset needs account email, which RAP does not
                  send yet; an administrator resets passwords. */}
              <div id="reset-help" className="disclose" data-open={resetHelp} role="region">
                <div>
                  <p className="bg-muted text-muted-foreground rounded-[var(--radius-md)] px-3 py-2.5 text-[0.8125rem] leading-relaxed">
                    Passwords are reset by your RAP administrator. Ask them for a new one; RAP
                    doesn&apos;t email reset links yet.
                  </p>
                </div>
              </div>
            </div>

            <div className="enter-fade" style={enter(120)}>
              <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="accent-primary size-4 cursor-pointer rounded"
                  {...register("rememberMe")}
                />
                <span className="text-muted-foreground">Keep me signed in on this device</span>
              </label>
            </div>

            <div className="enter-fade pt-1" style={enter(160)}>
              <MorphSubmit
                phase={busy && phase === "idle" ? "submitting" : phase}
                label="Sign in"
                pendingLabel="Signing in"
              />
            </div>
          </form>

          {/* Development-only shortcut; removed entirely from production builds. */}
          <div className="enter-fade" style={enter(200)}>
            <DevPreviewEntry />
          </div>
        </div>
      ) : (
        <div key="mfa" className={cn("space-y-7", stepClass)}>
          <button
            type="button"
            onClick={backToCredentials}
            disabled={busy}
            className="text-muted-foreground hover:text-foreground -ml-1 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm transition-colors"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Use a different account
          </button>

          <header className="space-y-1.5">
            <h1 className="font-heading text-[1.75rem] leading-tight font-semibold tracking-tight">
              Enter your verification code
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Your account uses two-step verification. Enter the 6-digit code for{" "}
              <span className="text-foreground font-medium">{step.email}</span>. Codes expire
              after 5 minutes.
            </p>
          </header>

          <form
            noValidate
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              void submitCode(code);
            }}
          >
            <div className="space-y-2">
              <label htmlFor="mfa-code" className="text-sm font-medium">
                Verification code
              </label>
              <div key={shake} className={shake > 0 ? "auth-shake" : undefined}>
                <OtpInput
                  id="mfa-code"
                  value={code}
                  onChange={(v) => {
                    setCode(v);
                    if (codeError && !codeError.dead) setCodeError(null);
                  }}
                  onComplete={(v) => void submitCode(v)}
                  invalid={Boolean(codeError)}
                  disabled={busy || codeError?.dead}
                  describedBy={codeError ? "mfa-code-error" : undefined}
                  autoFocus
                />
              </div>
              {codeError ? (
                <p
                  id="mfa-code-error"
                  role="alert"
                  className="text-destructive enter-fade flex items-start gap-1.5 text-[0.8125rem]"
                >
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {codeError.text}
                </p>
              ) : null}
            </div>

            <MorphSubmit phase={phase} label="Verify and sign in" pendingLabel="Verifying" />
          </form>
        </div>
      )}
    </div>
  );
}
