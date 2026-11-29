import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { CANDIDATE_REPOSITORY } from '@rap/candidate';
import type { Candidate, CandidateRepository } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { AppException, ErrorCode, ResourceNotFoundException } from '@rap/shared';
import { randomUUID } from 'crypto';
import { decryptSecret, encryptSecret } from './mail-crypto';
import { MAIL_TRANSPORT_FACTORY, MailTransportFactory } from './mail-transport';
import {
  EMAIL_TEMPLATE_REPOSITORY,
  EmailTemplate,
  EmailTemplateRepository,
  MAIL_SETTINGS_REPOSITORY,
  MailSettings,
  MailSettingsRepository,
  OUTREACH_EMAIL_REPOSITORY,
  OutreachEmail,
  OutreachEmailRepository,
} from './outreach.entities';
import {
  TEMPLATE_VARIABLES,
  TemplateValues,
  renderTemplate,
  textToHtml,
  toPublicReqId,
  unknownPlaceholders,
} from './template-engine';

export const MAX_RECIPIENTS = 50;
const RESEND_WINDOW_MS = 24 * 60 * 60 * 1000;
const SEND_GAP_MS = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLACEHOLDER_DOMAIN = '@sourced.local';

export interface MailSettingsView {
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  smtpHost: string;
  smtpPort: number | null;
  smtpSecure: boolean;
  smtpUser: string;
  hasPassword: boolean;
  verifiedAt: string | null;
  updatedAt: string | null;
}

export interface MailSettingsInput {
  fromName: string;
  fromEmail: string;
  replyTo?: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword?: string;
}

export interface TemplateInput {
  name: string;
  subject: string;
  body: string;
}

export interface OutreachRequest {
  templateId?: string;
  subject?: string;
  body?: string;
  candidateIds: string[];
  requirementId?: string;
}

export interface OutreachRecipient {
  candidateId: string;
  name: string;
  email: string | null;
  sendable: boolean;
  reason: string | null;
  subject: string;
  body: string;
}

export interface OutreachSendResult {
  batchId: string;
  sent: number;
  skipped: { candidateId: string; reason: string }[];
  failed: { candidateId: string; error: string }[];
  dryRun: boolean;
}

interface ResolvedTemplate {
  id: string | null;
  subject: string;
  body: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Candidate email outreach.
 *
 * Messages go out through the recruiter's own mailbox over SMTP, one at a time
 * with a short gap, never more than MAX_RECIPIENTS per request. EMAIL_DRY_RUN
 * renders and logs everything without sending, which is how RAP is tested
 * without emailing real people.
 */
@Injectable()
export class OutreachService {
  private readonly logger = new Logger(OutreachService.name);

  constructor(
    @Inject(MAIL_SETTINGS_REPOSITORY) private readonly settings: MailSettingsRepository,
    @Inject(EMAIL_TEMPLATE_REPOSITORY) private readonly templates: EmailTemplateRepository,
    @Inject(OUTREACH_EMAIL_REPOSITORY) private readonly log: OutreachEmailRepository,
    @Inject(CANDIDATE_REPOSITORY) private readonly candidates: CandidateRepository,
    private readonly requirements: RequirementService,
    @Inject(MAIL_TRANSPORT_FACTORY) private readonly transportFactory: MailTransportFactory,
  ) {}

  get dryRun(): boolean {
    return process.env.EMAIL_DRY_RUN === 'true';
  }

  // ---------------------------------------------------------------------
  // Sender settings
  // ---------------------------------------------------------------------

  async getSettings(userId: string): Promise<MailSettingsView> {
    return this.toView(await this.settings.findByUserId(userId));
  }

  async saveSettings(userId: string, input: MailSettingsInput): Promise<MailSettingsView> {
    const existing = await this.settings.findByUserId(userId);
    const now = new Date().toISOString();
    const newPassword = input.smtpPassword?.trim() ? input.smtpPassword : null;

    const connectionChanged =
      !existing ||
      existing.smtpHost !== input.smtpHost ||
      existing.smtpPort !== input.smtpPort ||
      existing.smtpSecure !== input.smtpSecure ||
      existing.smtpUser !== input.smtpUser ||
      existing.fromEmail !== input.fromEmail ||
      newPassword !== null;

    const saved = await this.settings.upsert({
      id: existing?.id ?? randomUUID(),
      userId,
      fromName: input.fromName.trim(),
      fromEmail: input.fromEmail.trim(),
      replyTo: input.replyTo?.trim() || null,
      smtpHost: input.smtpHost.trim(),
      smtpPort: input.smtpPort,
      smtpSecure: input.smtpSecure,
      smtpUser: input.smtpUser.trim(),
      smtpPasswordEncrypted: newPassword ? encryptSecret(newPassword) : existing?.smtpPasswordEncrypted ?? null,
      // A changed connection has not been proven to work yet.
      verifiedAt: connectionChanged ? null : existing?.verifiedAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    return this.toView(saved);
  }

  async testSettings(userId: string): Promise<{ ok: boolean; error?: string }> {
    const settings = await this.requireSettings(userId);
    if (this.dryRun) {
      return { ok: true };
    }
    try {
      await this.transportFor(settings).send({
        from: this.fromHeader(settings),
        to: settings.fromEmail,
        replyTo: settings.replyTo ?? undefined,
        subject: 'RAP test email',
        text: 'This is a test from RAP. Your sender email is set up correctly.',
        html: textToHtml('This is a test from RAP. Your sender email is set up correctly.'),
      });
      await this.settings.upsert({ ...settings, verifiedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: this.describeSendError(error) };
    }
  }

  // ---------------------------------------------------------------------
  // Templates
  // ---------------------------------------------------------------------

  variables() {
    return TEMPLATE_VARIABLES;
  }

  async listTemplates(ownerId: string): Promise<EmailTemplate[]> {
    return this.templates.listByOwner(ownerId);
  }

  async createTemplate(ownerId: string, input: TemplateInput): Promise<EmailTemplate> {
    this.assertKnownPlaceholders(input.subject, input.body);
    if (await this.templates.findByOwnerAndName(ownerId, input.name.trim())) {
      throw new AppException(ErrorCode.CONFLICT, `You already have a template named "${input.name.trim()}".`, {
        status: HttpStatus.CONFLICT,
      });
    }
    const now = new Date().toISOString();
    return this.templates.create({
      id: randomUUID(),
      ownerId,
      name: input.name.trim(),
      subject: input.subject,
      body: input.body,
      createdAt: now,
      updatedAt: now,
    });
  }

  async updateTemplate(ownerId: string, id: string, input: TemplateInput): Promise<EmailTemplate> {
    const template = await this.ownedTemplate(ownerId, id);
    this.assertKnownPlaceholders(input.subject, input.body);
    const clash = await this.templates.findByOwnerAndName(ownerId, input.name.trim());
    if (clash && clash.id !== template.id) {
      throw new AppException(ErrorCode.CONFLICT, `You already have a template named "${input.name.trim()}".`, {
        status: HttpStatus.CONFLICT,
      });
    }
    const updated = await this.templates.update(template.id, {
      name: input.name.trim(),
      subject: input.subject,
      body: input.body,
      updatedAt: new Date().toISOString(),
    });
    return updated!;
  }

  async deleteTemplate(ownerId: string, id: string): Promise<void> {
    const template = await this.ownedTemplate(ownerId, id);
    await this.templates.delete(template.id);
  }

  // ---------------------------------------------------------------------
  // Outreach
  // ---------------------------------------------------------------------

  async preview(userId: string, request: OutreachRequest): Promise<{ recipients: OutreachRecipient[] }> {
    const template = await this.resolveTemplate(userId, request);
    const settings = await this.settings.findByUserId(userId);
    return { recipients: await this.buildRecipients(request, template, settings) };
  }

  async send(userId: string, request: OutreachRequest & { idempotencyKey: string }): Promise<OutreachSendResult> {
    // A repeated request (double click, retry after a timeout) returns the
    // original result instead of emailing everyone again.
    const previous = await this.log.findByIdempotencyKey(userId, request.idempotencyKey);
    if (previous.length > 0) {
      return this.summarise(previous[0]!.batchId, previous);
    }

    const settings = await this.requireSettings(userId);
    const template = await this.resolveTemplate(userId, request);
    const recipients = await this.buildRecipients(request, template, settings);
    const requirementIds = await this.requirementIdsFor(request, recipients);
    const transport = this.dryRun ? null : this.transportFor(settings);
    const batchId = randomUUID();
    const rows: OutreachEmail[] = [];

    for (const [index, recipient] of recipients.entries()) {
      const base: OutreachEmail = {
        id: randomUUID(),
        batchId,
        idempotencyKey: request.idempotencyKey,
        candidateId: recipient.candidateId,
        requirementId: requirementIds.get(recipient.candidateId) ?? null,
        templateId: template.id,
        toEmail: recipient.email ?? '',
        subject: recipient.subject,
        body: recipient.body,
        status: 'SKIPPED',
        error: recipient.reason,
        providerMessageId: null,
        sentById: userId,
        createdAt: new Date().toISOString(),
      };

      if (!recipient.sendable || !recipient.email) {
        rows.push(await this.log.create(base));
        continue;
      }

      if (!transport) {
        rows.push(await this.log.create({ ...base, status: 'DRY_RUN', error: null }));
        continue;
      }

      if (index > 0) await sleep(SEND_GAP_MS);
      try {
        const { messageId } = await transport.send({
          from: this.fromHeader(settings),
          to: recipient.email,
          replyTo: settings.replyTo ?? undefined,
          subject: recipient.subject,
          text: recipient.body,
          html: textToHtml(recipient.body),
        });
        rows.push(await this.log.create({ ...base, status: 'SENT', error: null, providerMessageId: messageId || null }));
      } catch (error) {
        const message = this.describeSendError(error);
        this.logger.warn(`Outreach send failed for candidate ${recipient.candidateId}: ${message}`);
        rows.push(await this.log.create({ ...base, status: 'FAILED', error: message }));
      }
    }

    this.logger.log(
      `Outreach batch ${batchId}: ${rows.filter((r) => r.status === 'SENT' || r.status === 'DRY_RUN').length} sent, ` +
        `${rows.filter((r) => r.status === 'SKIPPED').length} skipped, ${rows.filter((r) => r.status === 'FAILED').length} failed` +
        (this.dryRun ? ' (dry run)' : ''),
    );
    return this.summarise(batchId, rows);
  }

  async history(filter: { candidateId?: string; requirementId?: string }) {
    let requirementId = filter.requirementId;
    if (requirementId) {
      requirementId = (await this.requirements.getEntityByReqId(requirementId)).id;
    }
    const rows = await this.log.list({ candidateId: filter.candidateId, requirementId });
    const senderNames = new Map<string, string | null>();
    for (const sentById of new Set(rows.map((r) => r.sentById))) {
      senderNames.set(sentById, (await this.settings.findByUserId(sentById))?.fromName ?? null);
    }
    return rows.map((row) => ({
      id: row.id,
      candidateId: row.candidateId,
      requirementId: row.requirementId,
      toEmail: row.toEmail,
      subject: row.subject,
      status: row.status,
      error: row.error,
      sentAt: row.createdAt,
      sentByName: senderNames.get(row.sentById) ?? null,
    }));
  }

  // ---------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------

  private async buildRecipients(
    request: OutreachRequest,
    template: ResolvedTemplate,
    settings: MailSettings | null,
  ): Promise<OutreachRecipient[]> {
    const ids = [...new Set(request.candidateIds)];
    if (ids.length === 0 || ids.length > MAX_RECIPIENTS) {
      throw new AppException(ErrorCode.VALIDATION_FAILED, `Select between 1 and ${MAX_RECIPIENTS} candidates.`);
    }
    const found = new Map((await this.candidates.findManyByIds(ids)).map((c) => [c.id, c]));
    const fixedRequirement = request.requirementId
      ? await this.requirements.getEntityByReqId(request.requirementId)
      : null;
    const requirementCache = new Map<string, Awaited<ReturnType<RequirementService['getEntity']>> | null>();
    const since = new Date(Date.now() - RESEND_WINDOW_MS).toISOString();

    const recipients: OutreachRecipient[] = [];
    for (const id of ids) {
      const candidate = found.get(id);
      if (!candidate) {
        recipients.push({ candidateId: id, name: 'Unknown candidate', email: null, sendable: false, reason: 'Candidate not found.', subject: '', body: '' });
        continue;
      }

      let requirement = fixedRequirement;
      if (!requirement && candidate.requirementId) {
        if (!requirementCache.has(candidate.requirementId)) {
          requirementCache.set(
            candidate.requirementId,
            await this.requirements.getEntity(candidate.requirementId).catch(() => null),
          );
        }
        requirement = requirementCache.get(candidate.requirementId) ?? null;
      }

      const values = this.valuesFor(candidate, requirement, settings);
      const subject = renderTemplate(template.subject, values).trim();
      const body = renderTemplate(template.body, values);
      const reason = await this.skipReason(candidate, template.id, since);
      recipients.push({
        candidateId: candidate.id,
        name: this.fullName(candidate),
        email: this.contactEmail(candidate),
        sendable: reason === null,
        reason,
        subject,
        body,
      });
    }
    return recipients;
  }

  private async skipReason(candidate: Candidate, templateId: string | null, since: string): Promise<string | null> {
    const email = candidate.email?.trim() ?? '';
    if (!email || email.toLowerCase().endsWith(PLACEHOLDER_DOMAIN)) return 'No public email address.';
    if (!EMAIL_RE.test(email)) return 'The email address is not valid.';
    if (candidate.communicationPreferences?.email === false) return 'The candidate opted out of email.';
    if (templateId && (await this.log.findRecent(candidate.id, templateId, since)).length > 0) {
      return 'Already emailed with this template in the last 24 hours.';
    }
    return null;
  }

  private valuesFor(
    candidate: Candidate,
    requirement: { title: string; clientName: string; location: string; remote: boolean; reference: string } | null,
    settings: MailSettings | null,
  ): TemplateValues {
    return {
      'candidate.firstName': candidate.firstName,
      'candidate.lastName': candidate.lastName,
      'candidate.fullName': this.fullName(candidate),
      'candidate.headline': candidate.headline,
      'candidate.location': candidate.location,
      'candidate.skills': (candidate.skills ?? []).slice(0, 5).join(', '),
      'requirement.title': requirement?.title,
      'requirement.clientName': requirement?.clientName,
      'requirement.location': requirement
        ? [requirement.remote ? 'Remote' : null, requirement.location].filter(Boolean).join(', ')
        : null,
      'requirement.reference': requirement ? toPublicReqId(requirement.reference) : null,
      'sender.name': settings?.fromName,
      'sender.email': settings?.fromEmail,
    };
  }

  private async requirementIdsFor(request: OutreachRequest, recipients: OutreachRecipient[]) {
    const ids = new Map<string, string>();
    const fixed = request.requirementId ? (await this.requirements.getEntityByReqId(request.requirementId)).id : null;
    const candidates = await this.candidates.findManyByIds(recipients.map((r) => r.candidateId));
    for (const candidate of candidates) {
      const id = fixed ?? candidate.requirementId;
      if (id) ids.set(candidate.id, id);
    }
    return ids;
  }

  private async resolveTemplate(userId: string, request: OutreachRequest): Promise<ResolvedTemplate> {
    if (request.templateId) {
      const template = await this.ownedTemplate(userId, request.templateId);
      return { id: template.id, subject: template.subject, body: template.body };
    }
    if (!request.subject?.trim() || !request.body?.trim()) {
      throw new AppException(ErrorCode.VALIDATION_FAILED, 'Choose a template, or provide a subject and body.');
    }
    this.assertKnownPlaceholders(request.subject, request.body);
    return { id: null, subject: request.subject, body: request.body };
  }

  private async ownedTemplate(ownerId: string, id: string): Promise<EmailTemplate> {
    const template = await this.templates.findById(id);
    if (!template || template.ownerId !== ownerId) throw new ResourceNotFoundException('Email template', id);
    return template;
  }

  private assertKnownPlaceholders(subject: string, body: string): void {
    const unknown = unknownPlaceholders(`${subject}\n${body}`);
    if (unknown.length > 0) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        `Unknown placeholder${unknown.length > 1 ? 's' : ''}: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`,
        { details: unknown.map((k) => ({ field: 'body', message: `Unknown placeholder {{${k}}}` })) },
      );
    }
  }

  private async requireSettings(userId: string): Promise<MailSettings> {
    const settings = await this.settings.findByUserId(userId);
    if (!settings || !settings.smtpPasswordEncrypted || !settings.fromEmail || !settings.smtpHost) {
      throw new AppException(
        ErrorCode.MAIL_NOT_CONFIGURED,
        'Set up your sender email in Settings before sending.',
        { status: HttpStatus.CONFLICT },
      );
    }
    return settings;
  }

  private transportFor(settings: MailSettings) {
    return this.transportFactory({
      host: settings.smtpHost,
      port: settings.smtpPort,
      secure: settings.smtpSecure,
      user: settings.smtpUser,
      pass: decryptSecret(settings.smtpPasswordEncrypted!),
    });
  }

  private fromHeader(settings: MailSettings): string {
    const name = settings.fromName.replace(/["\r\n]/g, '').trim();
    return name ? `"${name}" <${settings.fromEmail}>` : settings.fromEmail;
  }

  private describeSendError(error: unknown): string {
    const err = error as { code?: string; responseCode?: number; message?: string };
    if (err?.code === 'EAUTH' || err?.responseCode === 535) {
      return 'The mail server rejected the username or password. Check the app password in Settings.';
    }
    if (err?.code === 'ECONNECTION' || err?.code === 'ETIMEDOUT' || err?.code === 'ESOCKET') {
      return 'Could not reach the mail server. Check the SMTP host, port and security setting.';
    }
    return (err?.message ?? 'The mail server refused the message.').slice(0, 300);
  }

  private summarise(batchId: string, rows: OutreachEmail[]): OutreachSendResult {
    return {
      batchId,
      sent: rows.filter((r) => r.status === 'SENT' || r.status === 'DRY_RUN').length,
      skipped: rows.filter((r) => r.status === 'SKIPPED').map((r) => ({ candidateId: r.candidateId, reason: r.error ?? 'Skipped.' })),
      failed: rows.filter((r) => r.status === 'FAILED').map((r) => ({ candidateId: r.candidateId, error: r.error ?? 'Failed.' })),
      dryRun: rows.some((r) => r.status === 'DRY_RUN'),
    };
  }

  private fullName(candidate: Candidate): string {
    return [candidate.firstName, candidate.lastName].filter((p) => p && p.trim()).join(' ').trim() || 'Candidate';
  }

  private contactEmail(candidate: Candidate): string | null {
    const email = candidate.email?.trim();
    return email && !email.toLowerCase().endsWith(PLACEHOLDER_DOMAIN) ? email : null;
  }

  private toView(settings: MailSettings | null): MailSettingsView {
    return {
      fromName: settings?.fromName ?? '',
      fromEmail: settings?.fromEmail ?? '',
      replyTo: settings?.replyTo ?? null,
      smtpHost: settings?.smtpHost ?? '',
      smtpPort: settings?.smtpPort ?? null,
      smtpSecure: settings?.smtpSecure ?? true,
      smtpUser: settings?.smtpUser ?? '',
      hasPassword: Boolean(settings?.smtpPasswordEncrypted),
      verifiedAt: settings?.verifiedAt ?? null,
      updatedAt: settings?.updatedAt ?? null,
    };
  }
}
