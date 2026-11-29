import type { ReactNode } from "react";

import { PortalShell } from "@/components/layout/portal-shell";
import { RouteGuard } from "@/components/auth/route-guard";

/**
 * Every route in this group requires a session. `RouteGuard` handles the
 * client-side lifecycle; `src/middleware.ts` performs the edge redirect before
 * the page is ever served.
 */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <RouteGuard>
      <PortalShell>{children}</PortalShell>
    </RouteGuard>
  );
}
