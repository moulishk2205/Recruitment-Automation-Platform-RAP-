import { Module } from '@nestjs/common';
import { EmployerProfileModule } from './profile/employer-profile.module';
import { RequirementsModule } from './requirements/requirements.module';

/**
 * Employer/client domain (RAP §5D): job/requirement management, employer company
 * profile, and client-facing dashboard. Re-exports RequirementsModule so
 * RequirementService is available to consumers.
 */
@Module({
  imports: [RequirementsModule, EmployerProfileModule],
  exports: [RequirementsModule, EmployerProfileModule],
})
export class EmployerModule {}
