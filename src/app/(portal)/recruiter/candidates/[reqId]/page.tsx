import type { Metadata } from "next";

import { RequirementWorkspaceView } from "@/apps/recruiter/components/requirement-workspace-view";

export const metadata: Metadata = {
  title: "Candidate workspace",
};

/**
 * A requirement's dedicated candidate workspace.
 *
 * One route serves every requirement; `reqId` is the public `RQ-YY-NNNNNNN`
 * form, which makes the URL shareable — opening it restores the whole
 * workspace.
 */
export default async function RequirementCandidatesPage({
  params,
}: {
  params: Promise<{ reqId: string }>;
}) {
  const { reqId } = await params;
  return <RequirementWorkspaceView reqId={decodeURIComponent(reqId)} />;
}
