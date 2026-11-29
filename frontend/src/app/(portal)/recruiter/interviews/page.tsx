import type { Metadata } from "next";

import { InterviewsView } from "@/apps/recruiter/components/interviews-view";

export const metadata: Metadata = {
  title: "Interviews",
};

export default function InterviewsPage() {
  return <InterviewsView />;
}
