import { redirect } from "next/navigation";

import { ROUTES } from "@/lib/config/routes";

/** Old address of a requirement's workspace; kept so saved links still work. */
export default async function LegacyRequirementCandidatesPage({
  params,
}: {
  params: Promise<{ reqId: string }>;
}) {
  const { reqId } = await params;
  redirect(ROUTES.recruiter.requirementCandidates(decodeURIComponent(reqId)));
}
