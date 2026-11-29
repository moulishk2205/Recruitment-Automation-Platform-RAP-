import { PrismaEmployerProfileRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { RequirementsModule } from '../requirements/requirements.module';
import { EmployerController } from './employer.controller';
import { EmployerService } from './employer.service';
import {
  EMPLOYER_PROFILE_REPOSITORY,
  InMemoryEmployerProfileRepository,
} from './employer-profile.repository';

@Module({
  imports: [RequirementsModule],
  controllers: [EmployerController],
  providers: [
    EmployerService,
    repositoryProvider(EMPLOYER_PROFILE_REPOSITORY, InMemoryEmployerProfileRepository, PrismaEmployerProfileRepository),
  ],
  exports: [EmployerService],
})
export class EmployerProfileModule {}
