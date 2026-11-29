"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useAuth } from "@/hooks/use-auth";
import { ROUTES } from "@/lib/config/routes";
import type { Permission, Role } from "@/lib/rbac/permissions";
import { ForbiddenState } from "@/components/auth/forbidden-state";
import { Spinner } from "@/components/ui/spinner";

export interface RouteGuardProps {
  children: ReactNode;
  /** Permissions required to view this route; any one of them suffices. */
  requiredPermissions?: readonly Permission[];
  /** Roles allowed to view this route. */
  allowedRoles?: readonly Role[];
}

/**
 * Client-side gate for a protected subtree.
 *
 * Runs alongside `src/middleware.ts`: middleware performs the cheap redirect
 * before the page is served, this handles the case where a session ends while
 * the user is already on the page.
 */
export function RouteGuard({ children, requiredPermissions, allowedRoles }: RouteGuardProps) {
  const router = useRouter();
  const { status, permissions, roles } = useAuth();

  useEffect(() => {
    if (status === "unauthenticated") {
      // Flag the redirect so middleware lets /login render even though a stale
      // httpOnly refresh cookie is still present. See src/middleware.ts.
      router.replace(`${ROUTES.login}?expired=1`);
    }
  }, [status, router]);

  if (status === "initialising") {
    return (
      <div
        className="flex min-h-[60vh] items-center justify-center"
        role="status"
        aria-label="Checking your session"
      >
        <Spinner size="md" className="text-primary" />
        <span className="sr-only">Checking your session…</span>
      </div>
    );
  }

  if (status === "unauthenticated") {
    // The effect above is redirecting; render nothing rather than flashing
    // protected chrome.
    return null;
  }

  const roleAllowed = !allowedRoles || allowedRoles.some((role) => roles.includes(role));
  const permissionAllowed =
    !requiredPermissions || requiredPermissions.some((p) => permissions.has(p));

  if (!roleAllowed || !permissionAllowed) {
    return <ForbiddenState />;
  }

  return <>{children}</>;
}
