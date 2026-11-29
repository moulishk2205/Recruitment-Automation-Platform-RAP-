import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import {
  PrismaEmailTemplateRepository,
  PrismaMailSettingsRepository,
  PrismaOutreachEmailRepository,
} from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import {
  InMemoryEmailTemplateRepository,
  InMemoryMailSettingsRepository,
  InMemoryOutreachEmailRepository,
} from './in-memory-outreach.repositories';
import { MAIL_TRANSPORT_FACTORY, smtpTransportFactory } from './mail-transport';
import { OutreachController } from './outreach.controller';
import {
  EMAIL_TEMPLATE_REPOSITORY,
  MAIL_SETTINGS_REPOSITORY,
  OUTREACH_EMAIL_REPOSITORY,
} from './outreach.entities';
import { OutreachService } from './outreach.service';

@Module({
  imports: [CandidateModule, EmployerModule],
  controllers: [OutreachController],
  providers: [
    OutreachService,
    repositoryProvider(MAIL_SETTINGS_REPOSITORY, InMemoryMailSettingsRepository, PrismaMailSettingsRepository),
    repositoryProvider(EMAIL_TEMPLATE_REPOSITORY, InMemoryEmailTemplateRepository, PrismaEmailTemplateRepository),
    repositoryProvider(OUTREACH_EMAIL_REPOSITORY, InMemoryOutreachEmailRepository, PrismaOutreachEmailRepository),
    { provide: MAIL_TRANSPORT_FACTORY, useValue: smtpTransportFactory },
  ],
  exports: [OutreachService],
})
export class OutreachModule {}
