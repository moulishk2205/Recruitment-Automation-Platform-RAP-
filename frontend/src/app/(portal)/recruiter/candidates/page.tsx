import type { Metadata } from "next";

import { TalentPoolView } from "@/apps/recruiter/components/talent-pool-view";

export const metadata: Metadata = {
  title: "Talent pool",
};

export default function TalentPoolPage() {
  return <TalentPoolView />;
}
