import { PrismaVendorRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { ComplianceController } from './compliance.controller';
import { ComplianceService } from './compliance.service';
import { InMemoryVendorRepository } from './vendors/in-memory-vendor.repository';
import { VENDOR_REPOSITORY } from './vendors/vendor.entity';
import { VendorService } from './vendors/vendor.service';

/**
 * Compliance domain (RAP §5G). Hosts the vendor registry and the compliance
 * rules engine. VENDOR_REPOSITORY → in-memory dev adapter (swap for Prisma).
 * ComplianceService is exported for the submission workflow.
 */
@Module({
  imports: [CandidateModule, EmployerModule],
  controllers: [ComplianceController],
  providers: [
    ComplianceService,
    VendorService,
    repositoryProvider(VENDOR_REPOSITORY, InMemoryVendorRepository, PrismaVendorRepository),
  ],
  exports: [ComplianceService, VendorService],
})
export class ComplianceModule {}
