import type { Metadata } from "next";
import { Suspense } from "react";

import { CandidatesView } from "@/apps/recruiter/components/candidates-view";

export const metadata: Metadata = {
  title: "Candidates",
};

export default function CandidatesPage() {
  // useSearchParams needs a Suspense boundary during prerendering.
  return (
    <Suspense fallback={null}>
      <CandidatesView />
    </Suspense>
  );
}
