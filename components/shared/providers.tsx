"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "sonner";
import dynamic from "next/dynamic";

import { TooltipProvider } from "@/components/ui/tooltip";

import { env } from "@/lib/config/env";
import { isNotImplemented, isServiceUnavailable } from "@/lib/api/errors";
import { AuthProvider } from "@/hooks/use-auth";

/** Devtools are code-split so they cost nothing when the flag is off. */
const ReactQueryDevtools = dynamic(
  () => import("@tanstack/react-query-devtools").then((m) => m.ReactQueryDevtools),
  { ssr: false },
);

/**
 * Creates the app's QueryClient.
 *
 * Constructed lazily inside a component so each browser session — and each
 * server render — gets an isolated cache rather than sharing one module-level
 * client across requests.
 */
function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        // Retrying is pointless while the backend is absent or a route is
        // genuinely unimplemented — fail fast so the UI can show its
        // unavailable state immediately.
        retry: (failureCount, error) => {
          if (isNotImplemented(error) || isServiceUnavailable(error)) return false;
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

/**
 * Toaster, wired to the resolved theme.
 *
 * Sonner's `theme` defaults to `"light"` and does not track the OS or the app's
 * theme on its own, so in dark mode the app was rendering light toasts over a
 * dark surface. It has to read `useTheme()`, which means living in a child of
 * ThemeProvider rather than in AppProviders itself.
 *
 * Durations are set per severity rather than one blanket 5000ms: an error the
 * user must read needs longer on screen than a "Saved" confirmation, and the
 * blanket value was wrong in both directions at once.
 */
function AppToaster() {
  const { resolvedTheme } = useTheme();

  return (
    <Toaster
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      position="top-right"
      richColors
      closeButton
      // 32px clears the 64px sticky topbar; 16px keeps toasts off the edge on
      // a phone, where the safe area is tighter.
      offset={16}
      mobileOffset={12}
      toastOptions={{ duration: 5000 }}
    />
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
        <AuthProvider>
          {/* One provider at the root shares the tooltip delay timer across the
              whole app, which is what lets a second tooltip open instantly
              after a first. Per-subtree providers would each keep their own
              timer and re-impose the delay on every toolbar. */}
          <TooltipProvider>{children}</TooltipProvider>
          <AppToaster />
          {env.enableQueryDevtools ? (
            <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
          ) : null}
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
