import type { Candidate, Requirement } from "@/lib/api/contracts/recruitment";
import type { MailSettings } from "@/lib/api/contracts/email";
import { contactEmail } from "@/lib/utils/contact";
import { toPublicReqId } from "@/lib/utils/req-id";

/**
 * Placeholder values for the template editor's local preview.
 *
 * Mirrors the keys the server documents at GET /email-templates/variables.
 * Only contexts that are present contribute keys: with no requirement chosen,
 * `requirement.*` stays out of the map and the preview shows those
 * placeholders as written instead of blanking them.
 *
 * Every value is read from a real record. Nothing is invented to make the
 * preview look complete.
 */
export function templatePreviewValues(context: {
  candidate?: Candidate | null;
  requirement?: Requirement | null;
  sender?: MailSettings | null;
}): Record<string, string> | null {
  const { candidate, requirement, sender } = context;
  if (!candidate && !requirement && !sender) return null;

  const values: Record<string, string> = {};

  if (candidate) {
    values["candidate.firstName"] = candidate.firstName;
    values["candidate.lastName"] = candidate.lastName;
    values["candidate.fullName"] = `${candidate.firstName} ${candidate.lastName}`.trim();
    values["candidate.headline"] = candidate.headline ?? "";
    values["candidate.location"] = candidate.location ?? "";
    values["candidate.skills"] = candidate.skills.slice(0, 5).join(", ");
  }

  if (requirement) {
    values["requirement.title"] = requirement.title;
    values["requirement.clientName"] = requirement.clientName;
    values["requirement.location"] = requirement.location;
    values["requirement.reference"] = toPublicReqId(requirement.reference);
  }

  // Sender keys only once the sender is actually set up; an empty from
  // address would otherwise preview as a blank where the signature goes.
  if (sender && sender.fromEmail.trim() !== "") {
    values["sender.name"] = sender.fromName;
    values["sender.email"] = sender.fromEmail;
  }

  return values;
}

/** Label for a candidate in a picker: name, then the real email when there is one. */
export function candidatePickerLabel(candidate: Candidate): string {
  const name = `${candidate.firstName} ${candidate.lastName}`.trim();
  const email = contactEmail(candidate.email);
  return email ? `${name} (${email})` : name;
}
