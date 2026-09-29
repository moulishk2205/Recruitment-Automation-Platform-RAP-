import { FlaskConical } from "lucide-react";

import { isDevPreviewEnabled } from "@/lib/config/dev-preview";

/**
 * Persistent marker shown while development preview mode is active.
 *
 * Deliberately loud and non-dismissible: a session that bypasses
 * authentication should never be mistakable for a real one, and the state
 * should be obvious in any screenshot or screen-share.
 *
 * Renders nothing — and is removed entirely — in production builds.
 */
export function DevPreviewBanner() {
  if (!isDevPreviewEnabled) return null;

  return (
    <div
      role="status"
      className="bg-warning text-warning-foreground flex items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-medium"
    >
      <FlaskConical className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        <strong className="font-semibold">Development preview</strong> — authentication is bypassed
        and no backend is connected. Data panels show their pending state; nothing here is real.
      </span>
    </div>
  );
}
