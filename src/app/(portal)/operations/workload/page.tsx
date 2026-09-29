import type { Metadata } from "next";

import { WorkloadView } from "@/apps/operations/components/workload-view";

export const metadata: Metadata = {
  title: "Workload",
};

export default function OperationsWorkloadPage() {
  return <WorkloadView />;
}
