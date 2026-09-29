"use client";

import type { ReactNode } from "react";

import { useAuth } from "@/hooks/use-auth";
import type { Permission, Role } from "@/lib/rbac/permissions";

export interface CanProps {
  /** Render children only if the user holds this permission. */
  permission?: Permission;
  /** Render children if the user holds ANY of these permissions. */
  anyOf?: readonly Permission[];
  /** Render children if the user holds ALL of these permissions. */
  allOf?: readonly Permission[];
  /** Restrict by role instead of (or in addition to) permission. */
  role?: Role;
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Conditionally renders UI based on the current user's permissions.
 *
 * Presentation only — hiding a control is a usability affordance, never a
 * security boundary. The backend must independently reject unauthorised calls.
 */
export function Can({ permission, anyOf, allOf, role, fallback = null, children }: CanProps) {
  const { permissions, roles } = useAuth();

  if (role && !roles.includes(role)) return <>{fallback}</>;
  if (permission && !permissions.has(permission)) return <>{fallback}</>;
  if (anyOf && !anyOf.some((p) => permissions.has(p))) return <>{fallback}</>;
  if (allOf && !allOf.every((p) => permissions.has(p))) return <>{fallback}</>;

  return <>{children}</>;
}
