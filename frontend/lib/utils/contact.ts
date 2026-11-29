/**
 * Candidate contact presentation.
 *
 * Sourced profiles without a public email are stored by the backend under a
 * stable placeholder (`sourced-<hash>@sourced.local`) so the email column stays
 * unique. That address reaches nobody, so it must never be shown, linked or
 * exported as if it were real contact information.
 */
const PLACEHOLDER_EMAIL_DOMAIN = "@sourced.local";

/** The candidate's real email, or `null` when RAP only holds a placeholder. */
export function contactEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  return email.toLowerCase().endsWith(PLACEHOLDER_EMAIL_DOMAIN) ? null : email;
}
