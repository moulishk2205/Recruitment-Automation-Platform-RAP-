import { PrismaTeamRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { EmployerModule } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { UsersModule } from '../users/users.module';
import { ManagerController, TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';
import { InMemoryTeamRepository, TEAM_REPOSITORY } from './teams.entities';

/**
 * Teams & Recruiting-Manager portal (gap analysis §5.4): team hierarchy,
 * per-recruiter/team metrics, and the pending-approvals queue.
 */
@Module({
  imports: [UsersModule, EmployerModule, RecruiterModule],
  controllers: [TeamsController, ManagerController],
  providers: [TeamsService, repositoryProvider(TEAM_REPOSITORY, InMemoryTeamRepository, PrismaTeamRepository)],
  exports: [TeamsService],
})
export class TeamsModule {}
