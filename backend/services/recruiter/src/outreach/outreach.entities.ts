/**
 * Candidate email outreach: per-user sender settings, templates, and a log of
 * every message (one row per recipient per send).
 */

export interface MailSettings {
  id: string;
  userId: string;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  /** AES-256-GCM ciphertext (see mail-crypto.ts). Never leaves the backend. */
  smtpPasswordEncrypted: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MailSettingsRepository {
  findByUserId(userId: string): Promise<MailSettings | null>;
  upsert(settings: MailSettings): Promise<MailSettings>;
}

export interface EmailTemplate {
  id: string;
  ownerId: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailTemplateRepository {
  listByOwner(ownerId: string): Promise<EmailTemplate[]>;
  findById(id: string): Promise<EmailTemplate | null>;
  findByOwnerAndName(ownerId: string, name: string): Promise<EmailTemplate | null>;
  create(template: EmailTemplate): Promise<EmailTemplate>;
  update(id: string, patch: Partial<EmailTemplate>): Promise<EmailTemplate | null>;
  delete(id: string): Promise<boolean>;
}

export type OutreachStatus = 'SENT' | 'FAILED' | 'DRY_RUN' | 'SKIPPED';

export interface OutreachEmail {
  id: string;
  batchId: string;
  idempotencyKey: string;
  candidateId: string;
  requirementId: string | null;
  templateId: string | null;
  toEmail: string;
  subject: string;
  body: string;
  status: OutreachStatus;
  error: string | null;
  providerMessageId: string | null;
  sentById: string;
  createdAt: string;
}

export interface OutreachEmailFilter {
  candidateId?: string;
  requirementId?: string;
}

export interface OutreachEmailRepository {
  create(row: OutreachEmail): Promise<OutreachEmail>;
  findByIdempotencyKey(sentById: string, idempotencyKey: string): Promise<OutreachEmail[]>;
  list(filter: OutreachEmailFilter): Promise<OutreachEmail[]>;
  /** Sent (or dry-run) messages for this candidate+template since `sinceIso`. */
  findRecent(candidateId: string, templateId: string, sinceIso: string): Promise<OutreachEmail[]>;
}

export const MAIL_SETTINGS_REPOSITORY = Symbol('MAIL_SETTINGS_REPOSITORY');
export const EMAIL_TEMPLATE_REPOSITORY = Symbol('EMAIL_TEMPLATE_REPOSITORY');
export const OUTREACH_EMAIL_REPOSITORY = Symbol('OUTREACH_EMAIL_REPOSITORY');
