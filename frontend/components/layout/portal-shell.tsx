"use client";

import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { DevPreviewBanner } from "@/components/layout/dev-preview-banner";

/**
 * Application chrome for every authenticated portal screen:
 * collapsible rail on desktop, off-canvas drawer on mobile.
 */
export function PortalShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="bg-surface-muted flex h-dvh flex-col overflow-hidden">
      <DevPreviewBanner />

      <div className="flex min-h-0 flex-1">
        {/* Desktop rail */}
        <aside
          className={cn(
            "border-sidebar-border hidden shrink-0 border-r transition-[width] duration-200 lg:block",
            collapsed ? "w-16" : "w-64",
          )}
        >
          <Sidebar collapsed={collapsed} onToggleCollapsed={() => setCollapsed((v) => !v)} />
        </aside>

        {/* Mobile drawer */}
        {mobileNavOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              type="button"
              className="absolute inset-0 cursor-default bg-black/50"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
            />
            <div className="absolute inset-y-0 left-0 w-64 shadow-xl">
              <Sidebar
                collapsed={false}
                onToggleCollapsed={() => setMobileNavOpen(false)}
                onNavigate={() => setMobileNavOpen(false)}
              />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main id="main-content" className="flex-1 scrollbar-thin overflow-y-auto">
            <div className="mx-auto max-w-[1600px] p-4 lg:p-6">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
