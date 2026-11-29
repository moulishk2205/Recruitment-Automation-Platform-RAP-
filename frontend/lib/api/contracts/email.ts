import { z } from "zod";

/**
 * Candidate email: sender settings, templates and outreach.
 *
 * Three concerns, one module, because each depends on the others: a template
 * is rendered with the sender's details, and outreach cannot run without both.
 *
 *   GET/PUT /me/mail-settings, POST /me/mail-settings/test
 *   GET/POST/PUT/DELETE /email-templates, GET /email-templates/variables
 *   POST /outreach/preview, POST /outreach/send, GET /outreach
 */

/** ISO-8601 instant; `offset: true` accepts `+00:00` as well as `Z`. */
const instantSchema = z.string().datetime({ offset: true });

/** A string the backend may send as null when nothing is set up yet. */
const textOrEmpty = z
  .string()
  .nullish()
  .transform((value) => value ?? "");

/* ===========================================================================
 * Sender settings — the signed-in user's own outgoing mailbox.
 * The password is write-only: the API reports `hasPassword`, never the value.
 * =========================================================================== */

export const mailSettingsSchema = z.object({
  fromName: textOrEmpty,
  fromEmail: textOrEmpty,
  replyTo: z
    .string()
    .nullish()
    .transform((value) => (value ? value : null)),
  smtpHost: textOrEmpty,
  smtpPort: z
    .number()
    .int()
    .nullish()
    .transform((value) => value ?? null),
  smtpSecure: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  smtpUser: textOrEmpty,
  hasPassword: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  verifiedAt: instantSchema.nullish().transform((value) => value ?? null),
  updatedAt: instantSchema.nullish().transform((value) => value ?? null),
});
export type MailSettings = z.infer<typeof mailSettingsSchema>;

/**
 * True when enough is saved for the server to attempt delivery.
 *
 * The server is still the authority — it answers 409 MAIL_NOT_CONFIGURED when
 * it disagrees — but checking here lets the email dialog explain the gap
 * before the recruiter has picked a template and reviewed recipients.
 */
export function isMailConfigured(settings: MailSettings | null | undefined): boolean {
  if (!settings) return false;
  return (
    settings.fromEmail.trim() !== "" &&
    settings.smtpHost.trim() !== "" &&
    settings.smtpPort !== null
  );
}

/** Error code the outreach endpoints return when sender settings are missing. */
export const MAIL_NOT_CONFIGURED = "MAIL_NOT_CONFIGURED";

export const mailTestResultSchema = z.object({
  ok: z.boolean(),
  error: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
});
export type MailTestResult = z.infer<typeof mailTestResultSchema>;

/**
 * PUT /me/mail-settings form.
 *
 * Built per render because one rule depends on server state: a password is
 * required only when none is saved yet. An empty password otherwise means
 * "keep the saved one", and is omitted from the request.
 */
export function mailSettingsFormSchema(hasSavedPassword: boolean) {
  return z
    .object({
      fromName: z.string().trim().min(1, "Enter the name candidates will see"),
      fromEmail: z
        .string()
        .trim()
        .min(1, "Enter the address emails are sent from")
        .email("Enter a valid email address"),
      replyTo: z.union([
        z.literal(""),
        z.string().trim().email("Enter a valid email address, or leave this empty"),
      ]),
      smtpHost: z.string().trim().min(1, "Enter your mail provider's SMTP server"),
      smtpPort: z.coerce
        .number({ invalid_type_error: "Enter a port number" })
        .int("Enter a whole number")
        .min(1, "Enter a port between 1 and 65535")
        .max(65535, "Enter a port between 1 and 65535"),
      smtpSecure: z.boolean(),
      smtpUser: z.string().trim().min(1, "Enter the username for your mailbox"),
      smtpPassword: z.string(),
    })
    .refine((values) => hasSavedPassword || values.smtpPassword.length > 0, {
      message: "Enter the password or app password for this mailbox",
      path: ["smtpPassword"],
    });
}
export type MailSettingsFormValues = z.output<ReturnType<typeof mailSettingsFormSchema>>;

/* ===========================================================================
 * Templates
 *
 * Placeholders are `{{key}}` or `{{key|fallback}}`. The server rejects
 * unknown keys on save; the editor checks the same list first so the
 * recruiter sees the problem while typing rather than after saving.
 * =========================================================================== */

export const emailTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string(),
  body: z.string(),
  updatedAt: instantSchema.nullish().transform((value) => value ?? null),
});
export type EmailTemplate = z.infer<typeof emailTemplateSchema>;

export const templateVariableSchema = z.object({
  key: z.string(),
  description: textOrEmpty,
  example: textOrEmpty,
});
export type TemplateVariable = z.infer<typeof templateVariableSchema>;

export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_SUBJECT_MAX = 200;

export const emailTemplateFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name the template so you can pick it when sending")
    .max(TEMPLATE_NAME_MAX, `Keep the name under ${TEMPLATE_NAME_MAX} characters`),
  subject: z
    .string()
    .trim()
    .min(1, "Enter a subject line")
    .max(TEMPLATE_SUBJECT_MAX, `Keep the subject under ${TEMPLATE_SUBJECT_MAX} characters`),
  body: z.string().trim().min(1, "Write the email body"),
});
export type EmailTemplateFormValues = z.output<typeof emailTemplateFormSchema>;

/**
 * One `{{ … }}` occurrence. Key characters match the documented keys
 * (`candidate.firstName`); anything else between the braces is still matched
 * so a typo such as `{{candidate first name}}` is reported, not ignored.
 */
const PLACEHOLDER = /\{\{\s*([^{}|]*?)\s*(?:\|([^{}]*))?\}\}/g;

export interface PlaceholderMatch {
  /** The whole `{{ … }}` text as written. */
  raw: string;
  key: string;
  fallback: string | null;
}

export function findPlaceholders(text: string): PlaceholderMatch[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => ({
    raw: match[0],
    key: (match[1] ?? "").trim(),
    fallback: match[2] === undefined ? null : match[2].trim(),
  }));
}

/** Placeholder keys in `text` that are not in `known`, de-duplicated, in order. */
export function unknownPlaceholders(text: string, known: ReadonlySet<string>): string[] {
  const unknown: string[] = [];
  for (const { key } of findPlaceholders(text)) {
    if (!known.has(key) && !unknown.includes(key)) unknown.push(key);
  }
  return unknown;
}

/**
 * Local preview rendering, used only while editing a template.
 *
 * A key present in `values` is replaced by its value, or by the fallback when
 * the value is empty — the same rule the server applies. A key absent from
 * `values` is left exactly as written: it belongs to a context the preview
 * doesn't have (no requirement chosen, sender not set up), and showing the
 * placeholder is more honest than showing a blank. What is actually sent is
 * always rendered by the server and reviewed per recipient before sending.
 */
export function renderTemplatePreview(
  text: string,
  values: Readonly<Record<string, string>> | null,
): string {
  if (!values) return text;
  return text.replace(PLACEHOLDER, (raw, rawKey: string, rawFallback: string | undefined) => {
    const key = rawKey.trim();
    if (!(key in values)) return raw;
    const value = values[key] ?? "";
    if (value.trim() !== "") return value;
    return rawFallback === undefined ? "" : rawFallback.trim();
  });
}

/* ===========================================================================
 * Outreach
 * =========================================================================== */

/** Most recipients one preview or send accepts. The API rejects more with a 400. */
export const MAX_OUTREACH_RECIPIENTS = 50;

export const outreachRecipientSchema = z.object({
  candidateId: z.string(),
  name: z.string(),
  email: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  sendable: z.boolean(),
  reason: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  subject: textOrEmpty,
  body: textOrEmpty,
});
export type OutreachRecipient = z.infer<typeof outreachRecipientSchema>;

export const outreachPreviewSchema = z.object({
  recipients: z.array(outreachRecipientSchema),
});
export type OutreachPreview = z.infer<typeof outreachPreviewSchema>;

export const outreachSendResultSchema = z.object({
  batchId: z.string(),
  /** A count; an array of sent records is tolerated and counted. */
  sent: z.union([
    z.number().int().nonnegative(),
    z.array(z.unknown()).transform((list) => list.length),
  ]),
  skipped: z
    .array(
      z.object({
        candidateId: z.string(),
        reason: textOrEmpty,
      }),
    )
    .default([]),
  failed: z
    .array(
      z.object({
        candidateId: z.string(),
        error: textOrEmpty,
      }),
    )
    .default([]),
  dryRun: z.boolean().default(false),
});
export type OutreachSendResult = z.infer<typeof outreachSendResultSchema>;

export const KNOWN_OUTREACH_STATUSES = ["SENT", "FAILED", "DRY_RUN", "SKIPPED"] as const;
export type KnownOutreachStatus = (typeof KNOWN_OUTREACH_STATUSES)[number];
export type OutreachStatus = KnownOutreachStatus | (string & {});

export function isKnownOutreachStatus(value: string): value is KnownOutreachStatus {
  return (KNOWN_OUTREACH_STATUSES as readonly string[]).includes(value);
}

/** Tolerant, like the candidate source: a new status must not fail the whole list. */
const outreachStatusSchema: z.ZodType<OutreachStatus> = z.union([
  z.enum(KNOWN_OUTREACH_STATUSES),
  z.string(),
]);

export const outreachRecordSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  requirementId: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  toEmail: textOrEmpty,
  subject: textOrEmpty,
  status: outreachStatusSchema,
  error: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  sentAt: instantSchema,
  sentByName: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
});
export type OutreachRecord = z.infer<typeof outreachRecordSchema>;

/** Request bodies. A template id, or an inline subject and body. */
export interface OutreachPreviewRequest {
  templateId?: string;
  subject?: string;
  body?: string;
  candidateIds: readonly string[];
  requirementId?: string;
}

export interface OutreachSendRequest extends OutreachPreviewRequest {
  /** One per confirmed send; a retried request with the same key is not sent twice. */
  idempotencyKey: string;
}

export interface OutreachListParams {
  candidateId?: string;
  requirementId?: string;
}

/** PUT /me/mail-settings body. An omitted password keeps the saved one. */
export interface MailSettingsUpdate {
  fromName: string;
  fromEmail: string;
  replyTo?: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword?: string;
}
