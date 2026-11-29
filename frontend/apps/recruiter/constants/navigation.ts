import {
  BarChart3,
  Briefcase,
  CalendarDays,
  KanbanSquare,
  LayoutDashboard,
  Send,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

import { PERMISSIONS, type Permission } from "@/lib/rbac/permissions";
import { ROUTES } from "@/lib/config/routes";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Item is hidden unless the user holds at least one of these. */
  permissions: readonly Permission[];
}

export interface NavSection {
  /** Omitted for the first, unlabelled group. */
  label?: string;
  items: readonly NavItem[];
}

/**
 * Recruiter Portal navigation.
 *
 * Each entry declares the permissions that reveal it, so the sidebar is
 * derived from the user's grants rather than hard-coded per role — adding the
 * remaining portals later means adding sections, not rewriting this.
 */
export const RECRUITER_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      {
        label: "Dashboard",
        href: ROUTES.recruiter.dashboard,
        icon: LayoutDashboard,
        permissions: [PERMISSIONS.REQUIREMENT_VIEW],
      },
    ],
  },
  {
    label: "Recruiting",
    items: [
      {
        label: "Requirements",
        href: ROUTES.recruiter.requirements,
        icon: Briefcase,
        permissions: [PERMISSIONS.REQUIREMENT_VIEW],
      },
      {
        label: "Talent pool",
        href: ROUTES.recruiter.candidates,
        icon: Users,
        permissions: [PERMISSIONS.CANDIDATE_VIEW],
      },
      {
        label: "Pipeline",
        href: ROUTES.recruiter.pipeline,
        icon: KanbanSquare,
        permissions: [PERMISSIONS.PIPELINE_VIEW],
      },
    ],
  },
  {
    label: "Engagement",
    items: [
      {
        label: "Submissions",
        href: ROUTES.recruiter.submissions,
        icon: Send,
        permissions: [PERMISSIONS.SUBMISSION_VIEW],
      },
      {
        label: "Interviews",
        href: ROUTES.recruiter.interviews,
        icon: CalendarDays,
        permissions: [PERMISSIONS.INTERVIEW_VIEW],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      {
        label: "Reports",
        href: ROUTES.recruiter.reports,
        icon: BarChart3,
        permissions: [PERMISSIONS.REPORT_VIEW],
      },
    ],
  },
  {
    label: "Workspace",
    items: [
      {
        label: "Settings",
        href: ROUTES.recruiter.settings,
        icon: Settings,
        permissions: [],
      },
    ],
  },
];
