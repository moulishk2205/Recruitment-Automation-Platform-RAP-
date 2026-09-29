import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginForm } from "@/apps/recruiter/components/login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
