import type { Metadata } from "next";

import { ReportsView } from "@/apps/recruiter/components/reports-view";

export const metadata: Metadata = {
  title: "Reports",
};

export default function ReportsPage() {
  return <ReportsView />;
}
