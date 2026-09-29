import type { Metadata } from "next";

import { AdminBillingView } from "@/apps/admin/components/billing-view";

export const metadata: Metadata = {
  title: "Billing",
};

export default function AdminBillingPage() {
  return <AdminBillingView />;
}
