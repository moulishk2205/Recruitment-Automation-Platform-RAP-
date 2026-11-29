import { Global, Module } from '@nestjs/common';
import { AI_SERVICE_CLIENT } from './ai/ai-service.contracts';
import { HttpAiServiceClient } from './ai/http-ai-service.client';
import { CREWAI_CLIENT } from './ai/crewai.client';
import { HttpCrewAiClient } from './ai/http-crewai.client';
import { IntegrationsController } from './health/integrations.controller';
import {
  CALENDAR_PROVIDER,
  ConsoleEmailProvider,
  ConsoleSmsProvider,
  EMAIL_PROVIDER,
  ENRICHMENT_PROVIDER,
  ESIGNATURE_PROVIDER,
  JOB_PORTAL_PROVIDER,
  NoopCalendarProvider,
  SMS_PROVIDER,
  StubESignatureProvider,
  StubEnrichmentProvider,
  StubJobPortalProvider,
} from './providers/communication.providers';
import { LocalStorageProvider } from './storage/local-storage.provider';
import { STORAGE_PROVIDER } from './storage/storage.provider';
import { StubWorkflowClient, WORKFLOW_CLIENT } from './temporal/temporal.client';

/**
 * Global integrations module (RAP §5J, §10, §11). Binds every external boundary
 * to a token so domain services depend on interfaces, never SDKs. Dev/stub
 * adapters are the defaults; production adapters (S3, SES/SendGrid, Twilio,
 * DocuSign, real FastAPI/Temporal clients) swap in behind the same tokens.
 */
@Global()
@Module({
  controllers: [IntegrationsController],
  providers: [
    { provide: AI_SERVICE_CLIENT, useClass: HttpAiServiceClient },
    { provide: CREWAI_CLIENT, useClass: HttpCrewAiClient },
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    { provide: WORKFLOW_CLIENT, useClass: StubWorkflowClient },
    { provide: EMAIL_PROVIDER, useClass: ConsoleEmailProvider },
    { provide: SMS_PROVIDER, useClass: ConsoleSmsProvider },
    { provide: CALENDAR_PROVIDER, useClass: NoopCalendarProvider },
    { provide: ESIGNATURE_PROVIDER, useClass: StubESignatureProvider },
    { provide: JOB_PORTAL_PROVIDER, useClass: StubJobPortalProvider },
    { provide: ENRICHMENT_PROVIDER, useClass: StubEnrichmentProvider },
  ],
  exports: [
    AI_SERVICE_CLIENT,
    CREWAI_CLIENT,
    STORAGE_PROVIDER,
    WORKFLOW_CLIENT,
    EMAIL_PROVIDER,
    SMS_PROVIDER,
    CALENDAR_PROVIDER,
    ESIGNATURE_PROVIDER,
    JOB_PORTAL_PROVIDER,
    ENRICHMENT_PROVIDER,
  ],
})
export class IntegrationsModule {}
