"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Bell, LogOut, Menu, Moon, Search, Sun } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { initials } from "@/lib/auth/types";
import { ROUTES } from "@/lib/config/routes";
import { toast } from "sonner";

export interface TopbarProps {
  onOpenMobileNav: () => void;
}

export function Topbar({ onOpenMobileNav }: TopbarProps) {
  const router = useRouter();
  const { user, displayName, logout } = useAuth();
  const [globalSearch, setGlobalSearch] = useState("");
  const { resolvedTheme, setTheme } = useTheme();

  // Theme depends on client state; render the toggle only after mount so the
  // server and client markup agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <header className="glass-bar sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 px-4 lg:px-6">
      <button
        type="button"
        onClick={onOpenMobileNav}
        className="text-muted-foreground hover:bg-muted hover:text-foreground flex cursor-pointer items-center justify-center rounded-md p-2 transition-colors lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      {/* Search — non-functional until the search endpoint exists. */}
      <div className="relative hidden max-w-md flex-1 sm:block">
        {/* z-10: the input's backdrop-blur paints it as its own layer, which
            would otherwise sit over this icon and smear it into a blur. */}
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="search"
          value={globalSearch}
          onChange={(event) => setGlobalSearch(event.target.value)}
          onKeyDown={(event) => {
            // No global search endpoint exists yet, so route the term to the
            // candidates list, which filters locally. Swap for a real
            // cross-entity search once the backend implements one.
            if (event.key === "Enter" && globalSearch.trim()) {
              router.push(
                `${ROUTES.recruiter.candidates}?q=${encodeURIComponent(globalSearch.trim())}`,
              );
            }
          }}
          placeholder="Search candidates…"
          title="Press Enter to search candidates"
          className={cn(
            "border-input/70 h-10 w-full rounded-lg border bg-white/60 pr-16 pl-10 shadow-[var(--shadow-xs)] backdrop-blur-sm dark:bg-white/5",
            "placeholder:text-muted-foreground text-base md:text-sm",
            "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-0",
          )}
        />
      </div>

      <div className="ml-auto flex items-center gap-1">
        {mounted ? (
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex cursor-pointer items-center justify-center rounded-md p-2 transition-colors"
            aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            {resolvedTheme === "dark" ? (
              <Sun className="size-4" aria-hidden="true" />
            ) : (
              <Moon className="size-4" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="size-8" />
        )}

        <button
          type="button"
          onClick={() =>
            toast.info("No new notifications", {
              description: "Alerts appear here once the notification service is connected.",
            })
          }
          className="text-muted-foreground hover:bg-muted hover:text-foreground relative flex cursor-pointer items-center justify-center rounded-md p-2 transition-colors"
          aria-label="Notifications"
        >
          <Bell className="size-4" aria-hidden="true" />
        </button>

        <div className="bg-border mx-1 h-6 w-px" aria-hidden="true" />

        <div className="flex items-center gap-2.5">
          <span
            className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            aria-hidden="true"
          >
            {user ? initials(user) : "—"}
          </span>
          <span className="hidden leading-tight sm:block">
            <span className="text-foreground block text-sm font-medium">{displayName}</span>
            <span className="text-muted-foreground block text-xs">
              {user?.jobTitle ?? user?.email}
            </span>
          </span>
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => void logout()}
          aria-label="Sign out"
          className="ml-1"
        >
          <LogOut aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
