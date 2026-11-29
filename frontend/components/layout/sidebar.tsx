"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { RapLogo } from "@/components/shared/rap-logo";
import { useAuth } from "@/hooks/use-auth";
import { portalForPathname, portalsForRoles } from "@/lib/config/portals";

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Closes the mobile drawer after navigating. */
  onNavigate?: () => void;
}

/**
 * Primary navigation rail.
 *
 * Items are filtered by the signed-in user's permissions, so the rail reflects
 * what they can actually do rather than a fixed per-role list.
 */
export function Sidebar({ collapsed, onToggleCollapsed, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const { permissions, roles } = useAuth();

  // The shell serves every portal; which navigation to show is derived from the
  // URL rather than passed down, so adding a portal needs no change here.
  const portal = portalForPathname(pathname);
  const available = portalsForRoles(roles);

  const sections = portal.navigation
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) => item.permissions.length === 0 || item.permissions.some((p) => permissions.has(p)),
      ),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="sidebar-surface text-sidebar-foreground flex h-full flex-col">
      {/* Brand */}
      <div
        className={cn(
          "border-sidebar-border flex h-16 shrink-0 items-center border-b",
          collapsed ? "justify-center px-2" : "justify-between px-4",
        )}
      >
        {/*
          Collapsed, the 64px rail has no room for a wordmark *and* a separate
          toggle, so the brand mark becomes the expand control: one large target
          that is always visible and reveals the chevron on hover/focus.

          A previous version positioned the toggle `absolute right-2` with no
          positioned ancestor, so it escaped the rail entirely and the sidebar
          could be collapsed but never reopened.
        */}
        {collapsed ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className={cn(
              "group hover:bg-sidebar-accent hidden size-10 cursor-pointer",
              "items-center justify-center rounded-lg transition-colors lg:flex",
            )}
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <RapLogo variant="mark" size="sm" className="group-hover:hidden" />
            <PanelLeftOpen
              className="hidden size-4 text-white group-hover:block"
              aria-hidden="true"
            />
          </button>
        ) : (
          <>
            <RapLogo variant="wordmark" size="md" onDark />
            <button
              type="button"
              onClick={onToggleCollapsed}
              className={cn(
                "hidden cursor-pointer items-center justify-center rounded-md p-1.5 lg:flex",
                "text-sidebar-foreground/60 hover:bg-sidebar-accent transition-colors hover:text-white",
              )}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="size-4" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Portal switcher — only shown when the user can access more than one. */}
      {available.length > 1 && !collapsed ? (
        <div className="border-sidebar-border border-b px-3 py-3">
          <p className="text-sidebar-foreground/40 px-1 pb-1.5 text-[0.625rem] font-semibold tracking-wider uppercase">
            Portal
          </p>
          <div className="flex gap-1">
            {available.map((item) => (
              <Link
                key={item.id}
                href={item.home}
                onClick={onNavigate}
                aria-current={item.id === portal.id ? "true" : undefined}
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-center text-xs font-medium transition-colors",
                  item.id === portal.id
                    ? "bg-sidebar-accent text-white"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-white",
                )}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {/* Navigation */}
      <nav
        className="flex-1 scrollbar-thin space-y-6 overflow-y-auto px-3 py-4"
        aria-label="Main navigation"
      >
        {sections.map((section, index) => (
          <div key={section.label ?? `section-${index}`} className="space-y-1">
            {section.label && !collapsed ? (
              <p className="text-sidebar-foreground/40 px-3 pb-1 text-[0.625rem] font-semibold tracking-wider uppercase">
                {section.label}
              </p>
            ) : null}

            {section.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    "nudge flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
                    collapsed && "justify-center px-2",
                    active
                      ? "nav-active text-white"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-white",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {!collapsed ? <span className="truncate">{item.label}</span> : null}
                  {collapsed ? <span className="sr-only">{item.label}</span> : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}
