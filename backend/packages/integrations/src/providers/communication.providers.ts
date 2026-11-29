import { Injectable } from '@nestjs/common';
import { RapLogger } from '@rap/logger';

/* ---------------------------------------------------------------------- */
/* Provider-neutral interfaces (RAP §5J). Domain services depend on these  */
/* tokens; concrete SDK adapters (SES/SendGrid/Twilio/DocuSign/…) plug in. */
/* ---------------------------------------------------------------------- */

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  cc?: string[];
}
export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<{ id: string }>;
}
export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

export interface SmsMessage {
  to: string;
  body: string;
}
export interface SmsProvider {
  readonly name: string;
  send(message: SmsMessage): Promise<{ id: string }>;
}
export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

export interface CalendarEvent {
  title: string;
  startsAt: string;
  durationMinutes: number;
  attendees: string[];
  timeZone?: string;
}
export interface CalendarProvider {
  readonly name: string;
  createEvent(event: CalendarEvent): Promise<{ eventId: string; joinUrl?: string }>;
}
export const CALENDAR_PROVIDER = Symbol('CALENDAR_PROVIDER');

export interface ESignatureRequest {
  documentName: string;
  signerEmail: string;
  signerName: string;
}
export interface ESignatureProvider {
  readonly name: string;
  requestSignature(request: ESignatureRequest): Promise<{ envelopeId: string; status: string }>;
}
export const ESIGNATURE_PROVIDER = Symbol('ESIGNATURE_PROVIDER');

export interface JobPortalSearch {
  portal: 'DICE' | 'MONSTER';
  booleanQuery: string;
}
export interface JobPortalProvider {
  readonly name: string;
  readonly configured: boolean;
  search(query: JobPortalSearch): Promise<{ results: unknown[] }>;
}
export const JOB_PORTAL_PROVIDER = Symbol('JOB_PORTAL_PROVIDER');

export interface EnrichmentProvider {
  readonly name: string;
  readonly configured: boolean;
  enrich(profileUrl: string): Promise<Record<string, unknown>>;
}
export const ENRICHMENT_PROVIDER = Symbol('ENRICHMENT_PROVIDER');

/* ---------------------------------------------------------------------- */
/* Dev/stub adapters — clearly labelled; no real delivery.                 */
/* ---------------------------------------------------------------------- */

@Injectable()
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console';
  constructor(private readonly logger: RapLogger) {}
  async send(message: EmailMessage): Promise<{ id: string }> {
    this.logger.debug(`[email:console] → ${message.to}: ${message.subject}`, 'EmailProvider');
    return { id: `console-${Date.now()}` };
  }
}

@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';
  constructor(private readonly logger: RapLogger) {}
  async send(message: SmsMessage): Promise<{ id: string }> {
    this.logger.debug(`[sms:console] → ${message.to}`, 'SmsProvider');
    return { id: `console-${Date.now()}` };
  }
}

@Injectable()
export class NoopCalendarProvider implements CalendarProvider {
  readonly name = 'none';
  async createEvent(): Promise<{ eventId: string; joinUrl?: string }> {
    return { eventId: `noop-${Date.now()}` };
  }
}

@Injectable()
export class StubESignatureProvider implements ESignatureProvider {
  readonly name = 'stub';
  async requestSignature(): Promise<{ envelopeId: string; status: string }> {
    return { envelopeId: `stub-${Date.now()}`, status: 'created' };
  }
}

@Injectable()
export class StubJobPortalProvider implements JobPortalProvider {
  readonly name = 'stub';
  readonly configured = false;
  async search(): Promise<{ results: unknown[] }> {
    return { results: [] };
  }
}

@Injectable()
export class StubEnrichmentProvider implements EnrichmentProvider {
  readonly name = 'stub';
  readonly configured = false;
  async enrich(): Promise<Record<string, unknown>> {
    return {};
  }
}
