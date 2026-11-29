import { Injectable } from '@nestjs/common';
import type {
  EmailTemplate,
  EmailTemplateRepository,
  MailSettings,
  MailSettingsRepository,
  OutreachEmail,
  OutreachEmailFilter,
  OutreachEmailRepository,
} from './outreach.entities';

@Injectable()
export class InMemoryMailSettingsRepository implements MailSettingsRepository {
  private readonly rows = new Map<string, MailSettings>();

  async findByUserId(userId: string): Promise<MailSettings | null> {
    return this.rows.get(userId) ?? null;
  }

  async upsert(settings: MailSettings): Promise<MailSettings> {
    this.rows.set(settings.userId, { ...settings });
    return { ...settings };
  }
}

@Injectable()
export class InMemoryEmailTemplateRepository implements EmailTemplateRepository {
  private readonly rows = new Map<string, EmailTemplate>();

  async listByOwner(ownerId: string): Promise<EmailTemplate[]> {
    return [...this.rows.values()]
      .filter((t) => t.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findById(id: string): Promise<EmailTemplate | null> {
    return this.rows.get(id) ?? null;
  }

  async findByOwnerAndName(ownerId: string, name: string): Promise<EmailTemplate | null> {
    return [...this.rows.values()].find((t) => t.ownerId === ownerId && t.name === name) ?? null;
  }

  async create(template: EmailTemplate): Promise<EmailTemplate> {
    this.rows.set(template.id, { ...template });
    return { ...template };
  }

  async update(id: string, patch: Partial<EmailTemplate>): Promise<EmailTemplate | null> {
    const row = this.rows.get(id);
    if (!row) return null;
    const next = { ...row, ...patch, id: row.id, ownerId: row.ownerId };
    this.rows.set(id, next);
    return { ...next };
  }

  async delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }
}

@Injectable()
export class InMemoryOutreachEmailRepository implements OutreachEmailRepository {
  private readonly rows: OutreachEmail[] = [];

  async create(row: OutreachEmail): Promise<OutreachEmail> {
    this.rows.push({ ...row });
    return { ...row };
  }

  async findByIdempotencyKey(sentById: string, idempotencyKey: string): Promise<OutreachEmail[]> {
    return this.rows.filter((r) => r.sentById === sentById && r.idempotencyKey === idempotencyKey);
  }

  async list(filter: OutreachEmailFilter): Promise<OutreachEmail[]> {
    return this.rows
      .filter(
        (r) =>
          (!filter.candidateId || r.candidateId === filter.candidateId) &&
          (!filter.requirementId || r.requirementId === filter.requirementId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findRecent(candidateId: string, templateId: string, sinceIso: string): Promise<OutreachEmail[]> {
    return this.rows.filter(
      (r) =>
        r.candidateId === candidateId &&
        r.templateId === templateId &&
        (r.status === 'SENT' || r.status === 'DRY_RUN') &&
        r.createdAt >= sinceIso,
    );
  }
}
