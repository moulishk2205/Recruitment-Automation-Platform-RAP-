import type { ReactNode } from "react";

import type { CSSProperties } from "react";
import { RapLogo } from "@/components/shared/rap-logo";
import { BRAND } from "@/lib/config/brand";

/** What a recruiter actually does in RAP, in order. */
const STEPS = [
  "Paste the job description. The requirement form fills itself in.",
  "RAP searches public sources and your own talent pool.",
  "Review a ranked shortlist that shows where every candidate came from.",
  "Email the people you choose, from your own mailbox.",
] as const;

/**
 * Split layout for unauthenticated screens: brand panel on the left (desktop
 * only), form on the right. The panel is decorative and is hidden from
 * assistive tech users' reading order on small screens by simply not rendering.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Brand panel */}
      <aside className="bg-brand-midnight relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="enter-fade relative" style={{ "--enter-delay": "0ms" } as CSSProperties}>
          <RapLogo variant="full" size="lg" onDark />
        </div>

        <div
          className="enter-rise relative space-y-8"
          style={{ "--enter-delay": "140ms" } as CSSProperties}
        >
          <div className="space-y-3">
            <h2 className="font-heading max-w-md text-3xl leading-tight font-bold text-white">
              Find, rank and contact candidates for every requirement.
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-white/70">
              Built for US IT staffing desks: one place from job description to first email.
            </p>
          </div>

          <ol className="max-w-md space-y-3">
            {STEPS.map((step, index) => (
              <li key={step} className="flex gap-3 text-sm leading-relaxed text-white/80">
                <span className="text-brand-gold font-mono text-xs leading-6">{String(index + 1).padStart(2, "0")}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <p className="relative text-xs text-white/40">
          © {new Date().getFullYear()} {BRAND.fullName}
        </p>
      </aside>

      {/* Form panel */}
      <main
        id="main-content"
        className="bg-background flex items-center justify-center px-6 py-12 sm:px-10"
      >
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <RapLogo variant="full" size="md" />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
