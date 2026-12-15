"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils/cn";
import { RapLogo } from "@/components/shared/rap-logo";
import { useAuth } from "@/hooks/use-auth";
import { portalForPathname, portalsForRoles } from "@/lib/config/portals";

export interface SidebarProps {
  /** Labels shown (pinned open, peeking, or the mobile drawer). */
  expanded: boolean;
  /** Pinned open on desktop. Not used by the mobile drawer. */
  pinned?: boolean;
  onTogglePinned?: () => void;
  /** Closes the mobile drawer or the peek after navigating. */
  onNavigate?: () => void;
  /** "drawer" is the mobile off-canvas copy: always expanded, no pin control. */
  variant?: "rail" | "drawer";
}

/** Platform-correct shortcut label for tooltips. */
function shortcutLabel(): string {
  if (typeof navigator === "undefined") return "Ctrl+B";
  return /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘B" : "Ctrl+B";
}

/**
 * Per-element stagger for the label cascade. Coming in, labels follow the
 * panel's growth top to bottom; going out they leave almost together, faster
 * than they came, so collapsing never feels like waiting.
 */
const cascade = (i: number): CSSProperties =>
  ({ "--in-delay": `${70 + i * 18}ms`, "--out-delay": `${i * 6}ms` }) as CSSProperties;

/**
 * Primary navigation.
 *
 * Items are filtered by the signed-in user's permissions, so the rail reflects
 * what they can actually do rather than a fixed per-role list.
 *
 * Icons never move. They sit in a fixed 64px column whether the panel is a
 * rail or open, so the eye has an anchor while the labels, headings and logo
 * animate around it (see `.nav-panel` in globals.css).
 */
export function Sidebar({
  expanded,
  pinned = true,
  onTogglePinned,
  onNavigate,
  variant = "rail",
}: SidebarProps) {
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

  // One running index across headings and items drives the cascade.
  let order = 0;
  const shortcut = shortcutLabel();

  return (
    <div className="sidebar-surface text-sidebar-foreground flex h-full flex-col">
      {/* Brand: the wordmark and the mark share one spot and cross-fade. */}
      <div className="border-sidebar-border relative flex h-16 shrink-0 items-center border-b px-4">
        <Link
          href={portal.home}
          onClick={onNavigate}
          aria-label="RAP home"
          className="relative flex h-10 items-center rounded-md"
        >
          <span className="nav-label whitespace-nowrap" style={cascade(0)}>
            <RapLogo variant="wordmark" size="md" onDark />
          </span>
          <span className="nav-mark absolute left-0 grid size-8 place-items-center">
            <RapLogo variant="mark" size="sm" onDark />
          </span>
        </Link>

        {variant === "rail" && onTogglePinned ? (
          <button
            type="button"
            onClick={onTogglePinned}
            aria-pressed={pinned}
            // Invisible while the rail is collapsed, so keep it out of the tab order.
            tabIndex={expanded ? undefined : -1}
            aria-label={pinned ? "Collapse sidebar" : "Keep sidebar open"}
            title={`${pinned ? "Collapse sidebar" : "Keep sidebar open"} (${shortcut})`}
            className={cn(
              "nav-label absolute right-3 hidden cursor-pointer items-center justify-center rounded-md p-1.5 lg:flex",
              "text-sidebar-foreground/60 hover:bg-sidebar-accent transition-colors hover:text-white",
            )}
            style={cascade(1)}
          >
            {pinned ? (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      {/* Portal switcher: only when the user can reach more than one portal,
          and only while the panel is open (it needs the width). */}
      {available.length > 1 && expanded ? (
        <div className="border-sidebar-border enter-fade border-b px-3 py-3">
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
                  "flex-1 rounded-md px-2 py-1.5 text-center text-xs font-medium whitespace-nowrap transition-colors",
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

      <nav
        className="flex-1 scrollbar-thin space-y-5 overflow-x-hidden overflow-y-auto px-3 py-4"
        aria-label="Main navigation"
      >
        {sections.map((section, index) => (
          <div key={section.label ?? `section-${index}`} className="space-y-1">
            {section.label ? (
              // Open, the heading reads; as a rail it folds into a short rule
              // under the icon column, so the groups stay visible.
              <div className="relative h-5" aria-hidden={!expanded || undefined}>
                <p
                  className="nav-label text-sidebar-foreground/40 px-3 text-[0.625rem] leading-5 font-semibold tracking-wider whitespace-nowrap uppercase"
                  style={cascade(++order)}
                >
                  {section.label}
                </p>
                <span className="nav-rule bg-sidebar-foreground/20 absolute top-1/2 left-3 h-px w-4" />
              </div>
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
                  title={expanded ? undefined : item.label}
                  className={cn(
                    "flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium",
                    active
                      ? "nav-active text-white"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-white",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {/* Kept in the DOM while collapsed (opacity, not removal),
                      so the link keeps its accessible name. */}
                  <span className="nav-label truncate whitespace-nowrap" style={cascade(++order)}>
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}
