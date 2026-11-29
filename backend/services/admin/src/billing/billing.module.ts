import { PrismaBillingRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { BILLING_REPOSITORY, InMemoryBillingRepository } from './billing.entity';
import { BillingController } from './billing.controller';
import { BillingMeController } from './billing-me.controller';
import { BillingService } from './billing.service';

/** Billing & subscriptions (BRD Super Admin + Employer portals). */
@Module({
  controllers: [BillingController, BillingMeController],
  providers: [
    BillingService,
    repositoryProvider(BILLING_REPOSITORY, InMemoryBillingRepository, PrismaBillingRepository),
  ],
  exports: [BillingService],
})
export class BillingModule {}
