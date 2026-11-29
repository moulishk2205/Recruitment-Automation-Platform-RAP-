import { PrismaSlaPolicyRepository, PrismaSlaBreachRepository, PrismaEscalationRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { EmployerModule } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { UsersModule } from '../users/users.module';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import {
  ESCALATION_REPOSITORY,
  InMemoryEscalationRepository,
  InMemorySlaBreachRepository,
  InMemorySlaPolicyRepository,
  SLA_BREACH_REPOSITORY,
  SLA_POLICY_REPOSITORY,
} from './domain/operations.entities';

/**
 * Operations portal (gap analysis §5.3): SLA policies/breaches, escalations, and
 * per-recruiter workload. Composes Users + Requirement + Pipeline read models.
 */
@Module({
  imports: [UsersModule, EmployerModule, RecruiterModule],
  controllers: [OperationsController],
  providers: [
    OperationsService,
    repositoryProvider(SLA_POLICY_REPOSITORY, InMemorySlaPolicyRepository, PrismaSlaPolicyRepository),
    repositoryProvider(SLA_BREACH_REPOSITORY, InMemorySlaBreachRepository, PrismaSlaBreachRepository),
    repositoryProvider(ESCALATION_REPOSITORY, InMemoryEscalationRepository, PrismaEscalationRepository),
  ],
  exports: [OperationsService],
})
export class OperationsModule {}
