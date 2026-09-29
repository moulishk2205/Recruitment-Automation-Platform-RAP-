import type { Metadata } from "next";

import { AdminUsersView } from "@/apps/admin/components/users-view";

export const metadata: Metadata = {
  title: "Users",
};

export default function AdminUsersPage() {
  return <AdminUsersView />;
}
