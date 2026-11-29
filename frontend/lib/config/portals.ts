import type { NavSection } from "@/apps/recruiter/constants/navigation";
import { RECRUITER_NAVIGATION } from "@/apps/recruiter/constants/navigation";
import { ADMIN_NAVIGATION } from "@/apps/admin/constants/navigation";
import { OPERATIONS_NAVIGATION } from "@/apps/operations/constants/navigation";
import { ROLES, type Role } from "@/lib/rbac/permissions";

/**
 * Portal registry.
 *
 * One place that maps a URL segment onto its navigation and display name, so
 * the shared shell serves every portal without knowing about any of them.
 * Adding a portal is an entry here plus its `apps/<portal>/` module.
 */
export type PortalId = "recruiter" | "operations" | "admin";

export interface PortalDefinition {
  id: PortalId;
  label: string;
  /** First path segment, e.g. `/admin/...`. */
  segment: string;
  navigation: readonly NavSection[];
  /** Roles that may switch into this portal. */
  roles: readonly Role[];
  home: string;
}

export const PORTALS: Record<PortalId, PortalDefinition> = {
  recruiter: {
    id: "recruiter",
    label: "Recruiter",
    segment: "recruiter",
    navigation: RECRUITER_NAVIGATION,
    roles: [ROLES.RECRUITER, ROLES.ADMIN, ROLES.SUPER_ADMIN],
    home: "/recruiter/dashboard",
  },
  operations: {
    id: "operations",
    label: "Operations",
    segment: "operations",
    navigation: OPERATIONS_NAVIGATION,
    roles: [ROLES.RESOURCE_MANAGER, ROLES.ADMIN, ROLES.SUPER_ADMIN],
    home: "/operations/dashboard",
  },
  admin: {
    id: "admin",
    label: "Administrator",
    segment: "admin",
    navigation: ADMIN_NAVIGATION,
    roles: [ROLES.ADMIN, ROLES.SUPER_ADMIN],
    home: "/admin/dashboard",
  },
};

/** Resolve the active portal from a pathname; defaults to recruiter. */
export function portalForPathname(pathname: string): PortalDefinition {
  const segment = pathname.split("/").filter(Boolean)[0];
  const match = Object.values(PORTALS).find((portal) => portal.segment === segment);
  return match ?? PORTALS.recruiter;
}

/** Portals the given roles may enter, for the portal switcher. */
export function portalsForRoles(roles: readonly Role[]): PortalDefinition[] {
  return Object.values(PORTALS).filter((portal) =>
    portal.roles.some((role) => roles.includes(role)),
  );
}
