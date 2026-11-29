import { Badge } from "@/components/ui/badge";
import { isKnownOutreachStatus, type OutreachStatus } from "@/lib/api/contracts/email";
import { ROUTES } from "@/lib/config/routes";

/** Settings deep links used wherever email setup is missing. */
export const SENDER_SETTINGS_HREF = `${ROUTES.recruiter.settings}?tab=profile#sender-email`;
export const TEMPLATE_SETTINGS_HREF = `${ROUTES.recruiter.settings}?tab=templates`;

const STATUS_PRESENTATION = {
  SENT: { label: "Sent", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
  DRY_RUN: { label: "Dry run, not delivered", variant: "info" },
  SKIPPED: { label: "Skipped", variant: "neutral" },
} as const;

/** One outreach record's delivery state. Text always carries the meaning, not colour. */
export function OutreachStatusBadge({ status }: { status: OutreachStatus }) {
  if (!isKnownOutreachStatus(status)) {
    return <Badge variant="neutral">{status}</Badge>;
  }
  const presentation = STATUS_PRESENTATION[status];
  return <Badge variant={presentation.variant}>{presentation.label}</Badge>;
}

/**
 * Recruiter-facing wording for why a candidate won't be emailed.
 *
 * The server may answer with a code or a sentence. Known codes get a plain
 * explanation; anything else is shown as the server wrote it, so a reason the
 * UI hasn't learned yet is still visible rather than hidden behind "Skipped".
 */
const SKIP_REASON_COPY: Record<string, string> = {
  NO_EMAIL: "No email address on file",
  MISSING_EMAIL: "No email address on file",
  PLACEHOLDER_EMAIL: "No public email was found when this person was sourced",
  INVALID_EMAIL: "The email address on file isn't valid",
  OPTED_OUT: "Asked not to be contacted by email",
  RECENTLY_EMAILED: "Already sent this template in the last 24 hours",
  ALREADY_EMAILED: "Already sent this template in the last 24 hours",
  RECENTLY_CONTACTED: "Already sent this template in the last 24 hours",
  DUPLICATE: "Already sent this template in the last 24 hours",
};

export function skipReasonText(reason: string | null | undefined): string {
  const trimmed = reason?.trim() ?? "";
  if (!trimmed) return "Won't be emailed";
  const code = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
  return SKIP_REASON_COPY[code] ?? trimmed;
}
