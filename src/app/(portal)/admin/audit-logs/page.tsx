import type { Metadata } from "next";

import { AuditLogsView } from "@/apps/admin/components/audit-logs-view";

export const metadata: Metadata = {
  title: "Audit logs",
};

export default function AdminAuditLogsPage() {
  return <AuditLogsView />;
}
