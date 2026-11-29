"use client";

import { useRouter } from "next/navigation";
import { FlaskConical } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { isDevPreviewEnabled } from "@/lib/config/dev-preview";
import { ROUTES } from "@/lib/config/routes";

/**
 * Sign-in shortcut into the Recruiter Portal for local development.
 *
 * Lets a developer explore protected screens without credentials and without a
 * backend. It establishes the preview session in React state only — no token is
 * minted, no user is fabricated beyond the synthetic placeholder, and no API
 * response is simulated, so every data surface still renders its genuine
 * backend-pending state.
 *
 * This module is aliased to `dev-preview-entry.stub.tsx` in any non-development
 * build (see `next.config.ts`), so neither the control nor its copy exists in a
 * production bundle.
 */
export function DevPreviewEntry() {
  const router = useRouter();
  const { enterDevPreview } = useAuth();

  if (!isDevPreviewEnabled) return null;

  function handleEnter() {
    if (enterDevPreview()) {
      router.replace(ROUTES.recruiter.dashboard);
    }
  }

  return (
    <div className="space-y-4">
      {/* OR divider */}
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="bg-border h-px flex-1" />
        <span className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
          or
        </span>
        <span className="bg-border h-px flex-1" />
      </div>

      <button
        type="button"
        onClick={handleEnter}
        className={[
          "group flex w-full cursor-pointer flex-col items-center gap-0.5 rounded-md",
          "border-warning/60 bg-warning/5 border border-dashed px-4 py-3",
          "hover:bg-warning/10 transition-colors duration-200",
          "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
        ].join(" ")}
      >
        <span className="text-foreground flex items-center gap-2 text-sm font-semibold">
          <FlaskConical className="text-brand-amber size-4" aria-hidden="true" />
          Continue in Developer Preview
        </span>
        <span className="text-muted-foreground text-xs">
          UI Preview • No Backend • No Authentication
        </span>
      </button>
    </div>
  );
}
