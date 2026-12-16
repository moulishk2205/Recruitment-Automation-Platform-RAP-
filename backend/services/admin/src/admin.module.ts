import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { BillingModule } from './billing/billing.module';
import { MasterDataModule } from './master-data/master-data.module';
import { SubmissionHistoryModule } from './submission-history/submission-history.module';
import { UsersModule } from './users/users.module';

/**
 * Admin domain aggregator (RAP §5B): user management + audit trail + master
 * data / configuration + billing + imported submission history. Re-exports UsersModule so the Auth feature
 * can consume UsersService.
 */
@Module({
  imports: [UsersModule, AuditModule, MasterDataModule, BillingModule, SubmissionHistoryModule],
  exports: [UsersModule, AuditModule, MasterDataModule, BillingModule],
})
export class AdminModule {}
