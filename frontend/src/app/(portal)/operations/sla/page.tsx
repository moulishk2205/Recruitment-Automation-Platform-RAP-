import type { Metadata } from "next";

import { SlaView } from "@/apps/operations/components/sla-view";

export const metadata: Metadata = {
  title: "Service levels",
};

export default function OperationsSlaPage() {
  return <SlaView />;
}
