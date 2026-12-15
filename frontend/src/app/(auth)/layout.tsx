import type { ReactNode } from "react";
import { ScrollText, ShieldCheck, Waypoints } from "lucide-react";

import { AuthStage } from "@/components/auth/auth-stage";
import { RapLogo } from "@/components/shared/rap-logo";
import { BRAND } from "@/lib/config/brand";

/**
 * Trust facts for the panel's foot. Each one is literally true of RAP today:
 * permissions come from roles, the backend records every sign-in attempt in
 * the audit log, and every candidate carries a record of where it was found.
 * Nothing here helps an attacker (the lockout threshold is not printed).
 */
const TRUST = [
  { icon: ShieldCheck, text: "Role-based access" },
  { icon: ScrollText, text: "Sign-ins are audit-logged" },
  { icon: Waypoints, text: "Every candidate keeps its source" },
] as const;

/**
 * Split layout for unauthenticated screens.
 *
 * Left (desktop only): a midnight panel holding one proof asset, a small
 * animated picture of RAP working a requirement, with trust facts at its foot.
 * Right: the form, alone, in a 376px column. Below lg the panel is not rendered
 * and the form stands by itself under the logo.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  const year = new Date().getFullYear();

  return (
    <div className="bg-background grid min-h-dvh lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
      <aside className="bg-brand-midnight relative hidden overflow-hidden border-white/[0.07] text-white lg:flex lg:border-r lg:flex-col lg:justify-between lg:p-10 xl:p-12">
        <div aria-hidden="true" className="auth-stage-bg pointer-events-none absolute inset-0" />

        <div className="enter-fade relative flex items-center justify-between">
          <RapLogo variant="full" size="lg" onDark />
          <span className="text-xs text-white/45">For US IT staffing desks</span>
        </div>

        <div className="relative flex flex-col items-start gap-6 py-6">
          <h2 className="font-heading max-w-[27rem] text-[1.75rem] leading-[1.2] font-semibold tracking-tight text-balance text-white [@media(max-height:760px)]:hidden">
            From job description to a ranked, sourced shortlist.
          </h2>
          <AuthStage />
        </div>

        <footer className="relative space-y-3 text-xs">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-white/55">
            {TRUST.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-1.5">
                <Icon className="size-3.5 text-white/40" aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
          <p className="text-white/30">
            © {year} {BRAND.fullName}
          </p>
        </footer>
      </aside>

      <main id="main-content" className="flex flex-col px-6 py-10 sm:px-10">
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-[23.5rem]">
            <div className="mb-10 lg:hidden">
              <RapLogo variant="full" size="md" />
            </div>
            {children}
          </div>
        </div>
        <p className="text-muted-foreground mt-10 text-center text-xs lg:hidden">
          © {year} {BRAND.fullName}
        </p>
      </main>
    </div>
  );
}
