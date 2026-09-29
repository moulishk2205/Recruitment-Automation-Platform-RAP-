import type { Metadata } from "next";

import { EscalationsView } from "@/apps/operations/components/escalations-view";

export const metadata: Metadata = {
  title: "Escalations",
};

export default function OperationsEscalationsPage() {
  return <EscalationsView />;
}
