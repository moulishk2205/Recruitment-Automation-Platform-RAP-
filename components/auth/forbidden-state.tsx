"use client";

import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

/**
 * Shown when an authenticated user reaches something their role does not
 * cover. Deliberately does not reveal whether the resource exists.
 */
export function ForbiddenState() {
  const router = useRouter();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="bg-destructive/10 text-destructive flex size-14 items-center justify-center rounded-full">
        <ShieldAlert className="size-6" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <h1 className="font-heading text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground mx-auto max-w-sm text-sm">
          You don&apos;t have permission to view this page. If you think this is a mistake, contact
          your administrator.
        </p>
      </div>
      <Button variant="secondary" size="sm" className="mt-2" onClick={() => router.back()}>
        Go back
      </Button>
    </div>
  );
}
