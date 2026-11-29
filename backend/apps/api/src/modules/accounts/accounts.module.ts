import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaAccountRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { ACCOUNT_REPOSITORY, EmployerModule, InMemoryAccountRepository } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';

/**
 * Accounts / Account-Manager portal (gap analysis §5.5). App-level so it can
 * compose Requirement (employer) + Submission (recruiter) read models without a
 * services-layer cycle. The Account entity/repo live in the employer domain.
 */
@Module({
  imports: [EmployerModule, RecruiterModule],
  controllers: [AccountsController],
  providers: [
    AccountsService,
    repositoryProvider(ACCOUNT_REPOSITORY, InMemoryAccountRepository, PrismaAccountRepository),
  ],
})
export class AccountsModule {}
