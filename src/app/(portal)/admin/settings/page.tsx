import type { Metadata } from "next";

import { SystemHealthView } from "@/apps/admin/components/system-health-view";

export const metadata: Metadata = {
  title: "System health",
};

export default function AdminSystemHealthPage() {
  return <SystemHealthView />;
}
