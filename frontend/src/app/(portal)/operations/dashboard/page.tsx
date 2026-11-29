import type { Metadata } from "next";

import { OperationsDashboardView } from "@/apps/operations/components/operations-dashboard-view";

export const metadata: Metadata = {
  title: "Operations",
};

export default function OperationsDashboardPage() {
  return <OperationsDashboardView />;
}
