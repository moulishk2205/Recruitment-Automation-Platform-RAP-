/**
 * Outreach template rendering.
 *
 * Syntax: {{key}} or {{key|fallback}}. A missing value uses the fallback, else
 * an empty string. Keys outside TEMPLATE_VARIABLES are rejected when a template
 * is saved, so a typo never reaches a candidate as a literal "{{candidte.name}}".
 */

export interface TemplateVariable {
  key: string;
  description: string;
  example: string;
}

export const TEMPLATE_VARIABLES: readonly TemplateVariable[] = [
  { key: 'candidate.firstName', description: "Candidate's first name (or their username when no name is known)", example: 'Priya' },
  { key: 'candidate.lastName', description: "Candidate's last name", example: 'Nair' },
  { key: 'candidate.fullName', description: "Candidate's full name", example: 'Priya Nair' },
  { key: 'candidate.headline', description: 'Current role or headline', example: 'Senior Java Developer' },
  { key: 'candidate.location', description: "Candidate's location", example: 'Dallas, TX' },
  { key: 'candidate.skills', description: 'Top five skills, comma separated', example: 'Java, Spring Boot, Kafka' },
  { key: 'requirement.title', description: 'Job title of the requirement', example: 'Java Software Engineer' },
  { key: 'requirement.clientName', description: 'Client the requirement is for', example: 'Atrizet' },
  { key: 'requirement.location', description: 'Job location', example: 'Remote, Canada' },
  { key: 'requirement.reference', description: 'Requirement ID as shown in RAP', example: 'RQ-26-0000011' },
  { key: 'sender.name', description: 'Your name as set in Sender email', example: 'Riya Recruiter' },
  { key: 'sender.email', description: 'Your sending address', example: 'riya@company.com' },
];

const KNOWN_KEYS = new Set(TEMPLATE_VARIABLES.map((v) => v.key));

const PLACEHOLDER = /\{\{\s*([A-Za-z][\w.]*)\s*(?:\|([^}]*))?\}\}/g;

export type TemplateValues = Partial<Record<string, string | null | undefined>>;

/** Placeholder keys used in `text` that RAP does not know. */
export function unknownPlaceholders(text: string): string[] {
  const unknown = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (!KNOWN_KEYS.has(match[1]!)) unknown.add(match[1]!);
  }
  return [...unknown];
}

export function renderTemplate(text: string, values: TemplateValues): string {
  return text.replace(PLACEHOLDER, (_whole, key: string, fallback: string | undefined) => {
    const value = values[key];
    if (value != null && String(value).trim() !== '') return String(value);
    return (fallback ?? '').trim();
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Plain text to minimal HTML: escaped, paragraphs and line breaks preserved. */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/** `REQ-2026-0011` -> `RQ-26-0000011`, the form recruiters see in the UI. */
export function toPublicReqId(reference: string): string {
  if (/^RQ-\d{2}-\d{7}$/i.test(reference)) return reference.toUpperCase();
  const match = /^REQ-(\d{4})-(\d+)$/i.exec(reference);
  return match ? `RQ-${match[1]!.slice(-2)}-${match[2]!.padStart(7, '0')}` : reference;
}
