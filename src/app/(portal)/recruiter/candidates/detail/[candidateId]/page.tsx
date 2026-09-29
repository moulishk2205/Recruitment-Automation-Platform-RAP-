import type { Metadata } from "next";

import { CandidateDetailView } from "@/apps/recruiter/components/candidate-detail-view";

export const metadata: Metadata = {
  title: "Candidate",
};

/**
 * A candidate's own record.
 *
 * The path carries a `detail` segment because the sibling `[reqId]` route at
 * `/recruiter/candidates/:reqId` is requirement-keyed — two dynamic segments
 * cannot share that position. The static segment resolves the ambiguity and
 * keeps both URLs readable: `/candidates/RQ-25-0000042` is a requirement's
 * workspace, `/candidates/detail/:id` is a person. This is the path already
 * declared as `ROUTES.recruiter.candidateDetail`.
 */
export default async function CandidateDetailPage({
  params,
}: {
  params: Promise<{ candidateId: string }>;
}) {
  const { candidateId } = await params;
  return <CandidateDetailView candidateId={decodeURIComponent(candidateId)} />;
}
