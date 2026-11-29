import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsView } from "@/apps/recruiter/components/settings-view";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  // SettingsView reads ?tab= so links can open the right tab directly.
  return (
    <Suspense>
      <SettingsView />
    </Suspense>
  );
}
