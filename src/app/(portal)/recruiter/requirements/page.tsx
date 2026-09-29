import type { Metadata } from "next";

import { RequirementsView } from "@/apps/recruiter/components/requirements-view";

export const metadata: Metadata = {
  title: "Requirements",
};

export default function RequirementsPage() {
  return <RequirementsView />;
}
