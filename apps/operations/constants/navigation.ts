import { AlertTriangle, ClipboardCheck, LayoutDashboard, Timer, Users } from "lucide-react";

import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ROUTES } from "@/lib/config/routes";
import type { NavSection } from "@/apps/recruiter/constants/navigation";

/**
 * Operations Portal navigation.
 *
 * Operations is the quality gate between the recruiter and the client:
 * a recruiter submits → `PENDING_RM_APPROVAL` → Operations approves, requests
 * changes, or rejects. Every entry maps to a verified backend capability.
 */
export const OPERATIONS_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      {
        label: "Dashboard",
        href: ROUTES.operations.dashboard,
        icon: LayoutDashboard,
        permissions: [PERMISSIONS.ANALYTICS_READ],
      },
    ],
  },
  {
    label: "Quality gate",
    items: [
      {
        label: "Review queue",
        href: ROUTES.operations.reviews,
        icon: ClipboardCheck,
        permissions: [PERMISSIONS.SUBMISSION_REVIEW],
      },
    ],
  },
  {
    label: "Service levels",
    items: [
      {
        label: "SLA",
        href: ROUTES.operations.sla,
        icon: Timer,
        permissions: [PERMISSIONS.SLA_VIEW],
      },
      {
        label: "Escalations",
        href: ROUTES.operations.escalations,
        icon: AlertTriangle,
        permissions: [PERMISSIONS.ESCALATION_VIEW],
      },
    ],
  },
  {
    label: "Capacity",
    items: [
      {
        label: "Workload",
        href: ROUTES.operations.workload,
        icon: Users,
        permissions: [PERMISSIONS.ANALYTICS_READ],
      },
    ],
  },
];
