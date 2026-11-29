import type { Metadata } from "next";

import { DashboardView } from "@/apps/recruiter/components/dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function RecruiterDashboardPage() {
  return <DashboardView />;
}
