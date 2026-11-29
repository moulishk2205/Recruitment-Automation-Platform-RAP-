import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { IsString } from 'class-validator';
import { TeamsService } from './teams.service';

class CreateTeamDto {
  @ApiProperty() @IsString() name!: string;
  @ApiProperty() @IsString() managerId!: string;
}
class AddMemberDto {
  @ApiProperty() @IsString() userId!: string;
}

@ApiTags('teams')
@ApiBearerAuth('access-token')
@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  @RequirePermissions(Permission.TEAM_VIEW)
  @ApiOperation({ summary: 'List teams' })
  list() {
    return this.teams.list();
  }

  @Post()
  @RequirePermissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Create a team' })
  create(@Body() dto: CreateTeamDto) {
    return this.teams.create(dto);
  }

  @Get(':id')
  @RequirePermissions(Permission.TEAM_VIEW)
  @ApiOperation({ summary: 'Get a team' })
  getById(@Param('id') id: string) {
    return this.teams.getById(id);
  }

  @Post(':id/members')
  @RequirePermissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Add a member to a team' })
  addMember(@Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.teams.addMember(id, dto.userId);
  }

  @Delete(':id/members/:userId')
  @RequirePermissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Remove a member from a team' })
  removeMember(@Param('id') id: string, @Param('userId') userId: string) {
    return this.teams.removeMember(id, userId);
  }

  @Get(':id/metrics')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Team performance metrics' })
  metrics(@Param('id') id: string) {
    return this.teams.teamMetrics(id);
  }
}

/** Manager routes outside the /teams prefix (gap analysis §5.4). */
@ApiTags('teams')
@ApiBearerAuth('access-token')
@Controller()
export class ManagerController {
  constructor(private readonly teams: TeamsService) {}

  @Get('analytics/recruiters/:id/performance')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Per-recruiter performance metrics' })
  performance(@Param('id') id: string) {
    return this.teams.recruiterPerformance(id);
  }

  @Get('approvals/pending')
  @RequirePermissions(Permission.SUBMISSION_REVIEW)
  @ApiOperation({ summary: 'Submissions pending RM approval' })
  pending() {
    return this.teams.pendingApprovals();
  }
}
