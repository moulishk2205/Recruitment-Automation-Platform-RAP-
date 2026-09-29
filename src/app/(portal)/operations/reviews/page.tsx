import type { Metadata } from "next";

import { ReviewQueueView } from "@/apps/operations/components/review-queue-view";

export const metadata: Metadata = {
  title: "Review queue",
};

export default function OperationsReviewsPage() {
  return <ReviewQueueView />;
}
