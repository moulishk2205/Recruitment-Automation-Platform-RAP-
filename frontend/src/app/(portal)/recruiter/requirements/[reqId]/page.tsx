import type { Metadata } from "next";

import { RequirementWorkspaceView } from "@/apps/recruiter/components/requirement-workspace-view";

export const metadata: Metadata = {
  title: "Requirement",
};

/**
 * A requirement's workspace: its shortlist, pipeline, outreach and details.
 * `reqId` is the public `RQ-YY-NNNNNNN` form (an internal id also resolves),
 * so the URL is shareable and opening it restores the whole workspace.
 */
export default async function RequirementWorkspacePage({
  params,
}: {
  params: Promise<{ reqId: string }>;
}) {
  const { reqId } = await params;
  return <RequirementWorkspaceView reqId={decodeURIComponent(reqId)} />;
}
