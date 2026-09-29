import type { ReactNode } from "react";
import { Bot, ShieldCheck, Sparkles, Workflow } from "lucide-react";

import type { CSSProperties } from "react";
import { RapLogo } from "@/components/shared/rap-logo";
import { BRAND } from "@/lib/config/brand";

const PILLARS = [
  { icon: Sparkles, label: "Intelligent", detail: "AI reads every requirement and résumé." },
  { icon: Workflow, label: "Automated", detail: "Sourcing to offer, orchestrated end to end." },
  { icon: ShieldCheck, label: "Secure", detail: "Auditable decisions, enterprise-grade access." },
  { icon: Bot, label: "Human-led", detail: "Agents execute. Recruiters decide." },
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
        {/* Teal wash + gold accent, echoing the brand gradient pair. */}
        <div
          className="bg-brand-teal/20 pointer-events-none absolute -top-32 -left-32 size-[28rem] rounded-full blur-3xl"
          aria-hidden="true"
        />
        <div
          className="bg-brand-gold/10 pointer-events-none absolute -right-24 -bottom-40 size-[24rem] rounded-full blur-3xl"
          aria-hidden="true"
        />

        <div className="enter-fade relative" style={{ "--enter-delay": "0ms" } as CSSProperties}>
          <RapLogo variant="full" size="lg" onDark />
        </div>

        <div
          className="enter-rise relative space-y-8"
          style={{ "--enter-delay": "140ms" } as CSSProperties}
        >
          <div className="space-y-3">
            <h2 className="font-heading max-w-md text-3xl leading-tight font-bold text-white">
              {BRAND.tagline}
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-white/70">
              RAP is an AI-powered recruitment platform that streamlines the entire hiring lifecycle
              — from requisition to onboarding — with intelligence, automation and human-centric
              workflows.
            </p>
          </div>

          <ul className="grid max-w-md gap-4 sm:grid-cols-2">
            {PILLARS.map(({ icon: Icon, label, detail }) => (
              <li key={label} className="flex gap-3">
                <span className="text-brand-gold mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10 ring-inset">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-white">{label}</span>
                  <span className="block text-xs leading-relaxed text-white/55">{detail}</span>
                </span>
              </li>
            ))}
          </ul>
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
