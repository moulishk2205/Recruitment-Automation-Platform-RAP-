import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaMessageRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { CandidateModule, DocumentModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { CandidatePortalController } from './candidate-portal.controller';
import { CandidatePortalService } from './candidate-portal.service';
import { InMemoryMessageRepository, MESSAGE_REPOSITORY } from './messaging/message.entity';
import { MessageService } from './messaging/message.service';

/**
 * Candidate self-service portal (app-level; composes candidate + recruiter +
 * employer read models to avoid a services-layer dependency cycle). Notifications
 * are global.
 */
@Module({
  imports: [CandidateModule, DocumentModule, EmployerModule, RecruiterModule],
  controllers: [CandidatePortalController],
  providers: [
    CandidatePortalService,
    MessageService,
    repositoryProvider(MESSAGE_REPOSITORY, InMemoryMessageRepository, PrismaMessageRepository),
  ],
})
export class CandidatePortalModule {}
