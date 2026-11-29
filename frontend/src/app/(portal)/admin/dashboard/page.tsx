import type { Metadata } from "next";

import { AdminDashboardView } from "@/apps/admin/components/admin-dashboard-view";

export const metadata: Metadata = {
  title: "Administration",
};

export default function AdminDashboardPage() {
  return <AdminDashboardView />;
}
