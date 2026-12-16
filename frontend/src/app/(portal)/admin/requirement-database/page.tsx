import type { Metadata } from "next";

import { RequirementDatabaseView } from "@/apps/admin/components/requirement-database/requirement-database-view";

export const metadata: Metadata = {
  title: "Requirement Database (RDB)",
};

export default function AdminRequirementDatabasePage() {
  return <RequirementDatabaseView />;
}
