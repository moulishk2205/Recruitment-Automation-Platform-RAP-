import type { Metadata } from "next";

import { SubmissionsView } from "@/apps/recruiter/components/submissions-view";

export const metadata: Metadata = {
  title: "Submissions",
};

export default function SubmissionsPage() {
  return <SubmissionsView />;
}
