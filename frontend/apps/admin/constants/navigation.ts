import {
  Activity,
  ChartColumnStacked,
  CreditCard,
  Database,
  LayoutDashboard,
  ScrollText,
  Settings,
  Users,
} from "lucide-react";

import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ROUTES } from "@/lib/config/routes";
import type { NavSection } from "@/apps/recruiter/constants/navigation";

/**
 * Administrator Portal navigation.
 *
 * Every entry maps to a capability the backend actually exposes
 * (`services/admin/**` plus `/users`). Sections the platform has no API for —
 * AI usage, team/client management, system health metrics — are deliberately
 * absent rather than shown as dead links.
 */
export const ADMIN_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      {
        label: "Dashboard",
        href: ROUTES.admin.dashboard,
        icon: LayoutDashboard,
        permissions: [PERMISSIONS.USER_VIEW],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      {
        label: "Requirement Database",
        href: ROUTES.admin.requirementDatabase,
        icon: ChartColumnStacked,
        permissions: [PERMISSIONS.SUBMISSION_HISTORY_VIEW],
      },
    ],
  },
  {
    label: "Access",
    items: [
      {
        label: "Users",
        href: ROUTES.admin.users,
        icon: Users,
        permissions: [PERMISSIONS.USER_VIEW],
      },
    ],
  },
  {
    label: "Governance",
    items: [
      {
        label: "Audit logs",
        href: ROUTES.admin.auditLogs,
        icon: ScrollText,
        permissions: [PERMISSIONS.AUDIT_VIEW],
      },
    ],
  },
  {
    label: "Commercial",
    items: [
      {
        label: "Billing",
        href: ROUTES.admin.billing,
        icon: CreditCard,
        permissions: [PERMISSIONS.BILLING_VIEW],
      },
    ],
  },
  {
    label: "Platform",
    items: [
      {
        label: "Master data",
        href: ROUTES.admin.masterData,
        icon: Database,
        permissions: [PERMISSIONS.SETTINGS_MANAGE],
      },
      {
        label: "System health",
        href: ROUTES.admin.settings,
        icon: Activity,
        permissions: [PERMISSIONS.SETTINGS_MANAGE],
      },
      {
        label: "Settings",
        href: ROUTES.recruiter.settings,
        icon: Settings,
        permissions: [],
      },
    ],
  },
];
