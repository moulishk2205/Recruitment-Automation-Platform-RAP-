import { z } from "zod";

import { apiClient } from "@/lib/api/client";
import {
  emailTemplateSchema,
  mailSettingsSchema,
  mailTestResultSchema,
  outreachPreviewSchema,
  outreachRecordSchema,
  outreachSendResultSchema,
  templateVariableSchema,
  type EmailTemplate,
  type EmailTemplateFormValues,
  type MailSettings,
  type MailSettingsUpdate,
  type MailTestResult,
  type OutreachListParams,
  type OutreachPreview,
  type OutreachPreviewRequest,
  type OutreachRecord,
  type OutreachSendRequest,
  type OutreachSendResult,
  type TemplateVariable,
} from "@/lib/api/contracts/email";

/**
 * Candidate email services.
 *
 * Same conventions as the recruitment services: typed passthrough, response
 * validated on the way out, nothing simulated. Delivery itself happens on the
 * server — the browser never talks to a mail server or sees the SMTP password.
 */

/**
 * Sending goes through the user's own SMTP server one message at a time, so a
 * batch of fifty can take far longer than an ordinary request.
 */
export const OUTREACH_SEND_TIMEOUT_MS = 180_000;

/** A test send waits on a remote mail server's handshake, which can be slow. */
export const MAIL_TEST_TIMEOUT_MS = 60_000;

export const mailSettingsService = {
  /** GET /me/mail-settings — 200 with empty values when nothing is saved. */
  async get(): Promise<MailSettings> {
    return mailSettingsSchema.parse(await apiClient.get<unknown>("/me/mail-settings"));
  },

  /** PUT /me/mail-settings — an empty password is omitted, keeping the saved one. */
  async update(values: MailSettingsUpdate): Promise<MailSettings> {
    const data = await apiClient.put<unknown>("/me/mail-settings", {
      fromName: values.fromName,
      fromEmail: values.fromEmail,
      replyTo: values.replyTo || undefined,
      smtpHost: values.smtpHost,
      smtpPort: values.smtpPort,
      smtpSecure: values.smtpSecure,
      smtpUser: values.smtpUser,
      smtpPassword: values.smtpPassword || undefined,
    });
    return mailSettingsSchema.parse(data);
  },

  /** POST /me/mail-settings/test — one email to the user's own from address. */
  async sendTest(): Promise<MailTestResult> {
    const data = await apiClient.post<unknown>("/me/mail-settings/test", undefined, {
      timeoutMs: MAIL_TEST_TIMEOUT_MS,
    });
    return mailTestResultSchema.parse(data);
  },
};

export const emailTemplatesService = {
  /** GET /email-templates */
  async list(): Promise<EmailTemplate[]> {
    return z.array(emailTemplateSchema).parse(await apiClient.get<unknown>("/email-templates"));
  },

  /** GET /email-templates/variables — the placeholder keys a template may use. */
  async variables(): Promise<TemplateVariable[]> {
    return z
      .array(templateVariableSchema)
      .parse(await apiClient.get<unknown>("/email-templates/variables"));
  },

  /** POST /email-templates */
  async create(values: EmailTemplateFormValues): Promise<EmailTemplate> {
    const data = await apiClient.post<unknown>("/email-templates", {
      name: values.name,
      subject: values.subject,
      body: values.body,
    });
    return emailTemplateSchema.parse(data);
  },

  /** PUT /email-templates/:id */
  async update(id: string, values: EmailTemplateFormValues): Promise<EmailTemplate> {
    const data = await apiClient.put<unknown>(`/email-templates/${encodeURIComponent(id)}`, {
      name: values.name,
      subject: values.subject,
      body: values.body,
    });
    return emailTemplateSchema.parse(data);
  },

  /** DELETE /email-templates/:id */
  async remove(id: string): Promise<void> {
    await apiClient.delete<void>(`/email-templates/${encodeURIComponent(id)}`);
  },
};

export const outreachService = {
  /**
   * POST /outreach/preview — renders every recipient's email and says who
   * would be skipped and why. Sends nothing.
   */
  async preview(request: OutreachPreviewRequest): Promise<OutreachPreview> {
    const data = await apiClient.post<unknown>("/outreach/preview", {
      templateId: request.templateId,
      subject: request.subject,
      body: request.body,
      candidateIds: request.candidateIds,
      requirementId: request.requirementId,
    });
    return outreachPreviewSchema.parse(data);
  },

  /** POST /outreach/send — sends to every sendable recipient. */
  async send(request: OutreachSendRequest): Promise<OutreachSendResult> {
    const data = await apiClient.post<unknown>(
      "/outreach/send",
      {
        templateId: request.templateId,
        subject: request.subject,
        body: request.body,
        candidateIds: request.candidateIds,
        requirementId: request.requirementId,
        idempotencyKey: request.idempotencyKey,
      },
      { timeoutMs: OUTREACH_SEND_TIMEOUT_MS },
    );
    return outreachSendResultSchema.parse(data);
  },

  /** GET /outreach — filters: candidateId, requirementId. */
  async list(params?: OutreachListParams): Promise<OutreachRecord[]> {
    const data = await apiClient.get<unknown>("/outreach", {
      query: { candidateId: params?.candidateId, requirementId: params?.requirementId },
    });
    return z.array(outreachRecordSchema).parse(data);
  },
};

/** Query keys, colocated with the services that own them. */
export const emailKeys = {
  mailSettings: () => ["email", "mail-settings"] as const,
  templates: () => ["email", "templates"] as const,
  variables: () => ["email", "template-variables"] as const,
  preview: (request: OutreachPreviewRequest) => ["email", "outreach", "preview", request] as const,
  outreach: (params?: OutreachListParams) => ["email", "outreach", "list", params ?? {}] as const,
};
