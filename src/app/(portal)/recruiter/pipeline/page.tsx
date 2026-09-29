import type { Metadata } from "next";

import { PipelineView } from "@/apps/recruiter/components/pipeline-view";

export const metadata: Metadata = {
  title: "Pipeline",
};

export default function PipelinePage() {
  return <PipelineView />;
}
