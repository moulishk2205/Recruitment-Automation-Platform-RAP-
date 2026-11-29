import type { Candidate } from '@rap/candidate';
import { randomBytes } from 'crypto';
import {
  InMemoryEmailTemplateRepository,
  InMemoryMailSettingsRepository,
  InMemoryOutreachEmailRepository,
} from './in-memory-outreach.repositories';
import { decryptSecret, encryptSecret } from './mail-crypto';
import type { MailMessage, MailTransportFactory } from './mail-transport';
import { OutreachService } from './outreach.service';
import { renderTemplate, textToHtml, toPublicReqId, unknownPlaceholders } from './template-engine';

const REQ = { id: 'req-uuid', reference: 'REQ-2026-0011', title: 'Java Software Engineer', clientName: 'Atrizet', location: 'Canada', remote: true };

function candidate(id: string, patch: Partial<Candidate> = {}): Candidate {
  return {
    id,
    requirementId: REQ.id,
    firstName: 'Priya',
    lastName: 'Nair',
    email: `${id}@mail.test`,
    headline: 'Senior Java Developer',
    location: 'Toronto, ON',
    skills: ['Java', 'Spring Boot', 'Kafka', 'AWS', 'Docker', 'Kubernetes'],
    communicationPreferences: { email: true, sms: false },
    ...patch,
  } as unknown as Candidate;
}

function setup(candidates: Candidate[], opts: { failFor?: string } = {}) {
  const sent: MailMessage[] = [];
  const factory: MailTransportFactory = () => ({
    async send(message) {
      if (opts.failFor && message.to === opts.failFor) {
        throw Object.assign(new Error('auth'), { code: 'EAUTH' });
      }
      sent.push(message);
      return { messageId: `<${sent.length}@test>` };
    },
  });
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const candidateRepo = { findManyByIds: async (ids: string[]) => ids.map((i) => byId.get(i)).filter(Boolean) };
  const requirements = { getEntity: async () => REQ, getEntityByReqId: async () => REQ };
  const settings = new InMemoryMailSettingsRepository();
  const templates = new InMemoryEmailTemplateRepository();
  const log = new InMemoryOutreachEmailRepository();
  const service = new OutreachService(settings, templates, log, candidateRepo as never, requirements as never, factory);
  return { service, sent, log };
}

async function configure(service: OutreachService) {
  await service.saveSettings('usr-1', {
    fromName: 'Riya Recruiter',
    fromEmail: 'riya@company.test',
    smtpHost: 'smtp.company.test',
    smtpPort: 465,
    smtpSecure: true,
    smtpUser: 'riya@company.test',
    smtpPassword: 'app-password',
  });
}

describe('outreach template engine', () => {
  it('fills values, uses fallbacks for missing ones, and leaves no braces behind', () => {
    const text = 'Hi {{candidate.firstName}}, {{candidate.headline|a developer}} at {{requirement.clientName|our client}}';
    expect(renderTemplate(text, { 'candidate.firstName': 'kbhavana', 'candidate.headline': '' })).toBe(
      'Hi kbhavana, a developer at our client',
    );
  });

  it('reports unknown placeholders', () => {
    expect(unknownPlaceholders('{{candidate.firstName}} {{candidte.name}} {{foo}}')).toEqual(['candidte.name', 'foo']);
  });

  it('escapes HTML and keeps line breaks', () => {
    expect(textToHtml('Hi <b>Ann</b>\nline two\n\nNext')).toBe('<p>Hi &lt;b&gt;Ann&lt;/b&gt;<br>line two</p>\n<p>Next</p>');
  });

  it('shows requirement references the way the UI does', () => {
    expect(toPublicReqId('REQ-2026-0011')).toBe('RQ-26-0000011');
  });
});

describe('mail secret encryption', () => {
  const original = process.env.MAIL_SECRET_KEY;
  afterEach(() => {
    process.env.MAIL_SECRET_KEY = original;
  });

  it('round-trips and never stores plain text', () => {
    process.env.MAIL_SECRET_KEY = randomBytes(32).toString('base64');
    const token = encryptSecret('s3cret-app-password');
    expect(token).not.toContain('s3cret');
    expect(decryptSecret(token)).toBe('s3cret-app-password');
  });

  it('refuses to store a password without a key', () => {
    delete process.env.MAIL_SECRET_KEY;
    expect(() => encryptSecret('x')).toThrow(/MAIL_SECRET_KEY/);
  });
});

describe('OutreachService', () => {
  const originalKey = process.env.MAIL_SECRET_KEY;
  const originalDry = process.env.EMAIL_DRY_RUN;
  beforeEach(() => {
    process.env.MAIL_SECRET_KEY = randomBytes(32).toString('base64');
    delete process.env.EMAIL_DRY_RUN;
  });
  afterAll(() => {
    process.env.MAIL_SECRET_KEY = originalKey;
    process.env.EMAIL_DRY_RUN = originalDry;
  });

  it('never returns the SMTP password', async () => {
    const { service } = setup([]);
    await configure(service);
    const view = await service.getSettings('usr-1');
    expect(view.hasPassword).toBe(true);
    expect(JSON.stringify(view)).not.toContain('app-password');
  });

  it('personalises each email and explains every skip', async () => {
    const { service } = setup([
      candidate('c1'),
      candidate('c2', { email: 'sourced-abc@sourced.local' }),
      candidate('c3', { communicationPreferences: { email: false, sms: false } } as never),
    ]);
    await configure(service);
    const template = await service.createTemplate('usr-1', {
      name: 'Intro',
      subject: '{{requirement.title}} at {{requirement.clientName}}',
      body: 'Hi {{candidate.firstName}}, {{requirement.reference}}. {{sender.name}}',
    });

    const { recipients } = await service.preview('usr-1', { templateId: template.id, candidateIds: ['c1', 'c2', 'c3', 'missing'] });

    expect(recipients[0]).toMatchObject({
      sendable: true,
      subject: 'Java Software Engineer at Atrizet',
      body: 'Hi Priya, RQ-26-0000011. Riya Recruiter',
    });
    expect(recipients.slice(1).map((r) => [r.sendable, r.reason])).toEqual([
      [false, 'No public email address.'],
      [false, 'The candidate opted out of email.'],
      [false, 'Candidate not found.'],
    ]);
  });

  it('rejects templates with unknown placeholders', async () => {
    const { service } = setup([]);
    await expect(
      service.createTemplate('usr-1', { name: 'Bad', subject: 'Hi', body: 'Hi {{candidate.nmae}}' }),
    ).rejects.toThrow(/candidate\.nmae/);
  });

  it('refuses to send before the sender is set up', async () => {
    const { service } = setup([candidate('c1')]);
    await expect(
      service.send('usr-1', { subject: 'Hi', body: 'Hi', candidateIds: ['c1'], idempotencyKey: 'key-00000001' }),
    ).rejects.toMatchObject({ code: 'MAIL_NOT_CONFIGURED' });
  });

  it('sends one message per sendable recipient and records failures', async () => {
    const { service, sent } = setup([candidate('c1'), candidate('c2'), candidate('c3', { email: '' })], {
      failFor: 'c2@mail.test',
    });
    await configure(service);

    const result = await service.send('usr-1', {
      subject: 'Role: {{requirement.title}}',
      body: 'Hi {{candidate.firstName}}',
      candidateIds: ['c1', 'c2', 'c3'],
      idempotencyKey: 'key-00000002',
    });

    expect(sent.map((m) => [m.to, m.subject, m.from])).toEqual([
      ['c1@mail.test', 'Role: Java Software Engineer', '"Riya Recruiter" <riya@company.test>'],
    ]);
    expect(result.sent).toBe(1);
    expect(result.failed).toEqual([{ candidateId: 'c2', error: expect.stringContaining('username or password') }]);
    expect(result.skipped).toEqual([{ candidateId: 'c3', reason: 'No public email address.' }]);
    expect(result.dryRun).toBe(false);
  });

  it('does not send twice for the same idempotency key', async () => {
    const { service, sent } = setup([candidate('c1')]);
    await configure(service);
    const request = { subject: 'Hi', body: 'Hi', candidateIds: ['c1'], idempotencyKey: 'key-00000003' };

    const first = await service.send('usr-1', request);
    const second = await service.send('usr-1', request);

    expect(sent).toHaveLength(1);
    expect(second).toEqual(first);
  });

  it('dry run renders and logs without sending', async () => {
    process.env.EMAIL_DRY_RUN = 'true';
    const { service, sent, log } = setup([candidate('c1')]);
    await configure(service);

    const result = await service.send('usr-1', {
      subject: 'Hi', body: 'Hi {{candidate.firstName}}', candidateIds: ['c1'], idempotencyKey: 'key-00000004',
    });

    expect(sent).toHaveLength(0);
    expect(result).toMatchObject({ sent: 1, dryRun: true });
    expect((await log.list({ candidateId: 'c1' }))[0]).toMatchObject({ status: 'DRY_RUN', body: 'Hi Priya' });
  });

  it('skips a candidate already emailed with the same template today', async () => {
    process.env.EMAIL_DRY_RUN = 'true';
    const { service } = setup([candidate('c1')]);
    await configure(service);
    const template = await service.createTemplate('usr-1', { name: 'T', subject: 'S', body: 'B' });

    await service.send('usr-1', { templateId: template.id, candidateIds: ['c1'], idempotencyKey: 'key-00000005' });
    const again = await service.send('usr-1', { templateId: template.id, candidateIds: ['c1'], idempotencyKey: 'key-00000006' });

    expect(again.skipped).toEqual([{ candidateId: 'c1', reason: 'Already emailed with this template in the last 24 hours.' }]);
  });
});
