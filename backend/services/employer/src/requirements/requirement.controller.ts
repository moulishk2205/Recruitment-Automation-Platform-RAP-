import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { CreateRequirementDto } from './dto/create-requirement.dto';
import {
  AssignRecruiterDto,
  DeclineRequirementDto,
  ListRequirementsQueryDto,
  UpdateRequirementDto,
} from './dto/requirement-actions.dto';
import { RequirementService } from './requirement.service';

@ApiTags('requirements')
@ApiBearerAuth('access-token')
@Controller('requirements')
export class RequirementController {
  constructor(private readonly requirements: RequirementService) {}

  @Post()
  @RequirePermissions(Permission.REQUIREMENT_CREATE)
  @ApiOperation({ summary: 'Create a requirement (job order)' })
  create(@Body() dto: CreateRequirementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.REQUIREMENT_READ)
  @ApiOperation({ summary: 'List requirements (bare array + X-Total-* headers)' })
  list(@Query() query: ListRequirementsQueryDto) {
    return this.requirements.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.REQUIREMENT_READ)
  @ApiOperation({ summary: 'Get a requirement by id' })
  getById(@Param('id') id: string) {
    return this.requirements.getById(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.REQUIREMENT_UPDATE)
  @ApiOperation({ summary: 'Update a requirement' })
  update(@Param('id') id: string, @Body() dto: UpdateRequirementDto) {
    return this.requirements.update(id, dto);
  }

  @Post(':id/assign')
  @RequirePermissions(Permission.REQUIREMENT_ASSIGN)
  @ApiOperation({ summary: 'Assign a recruiter (OPEN → ASSIGNED)' })
  assign(@Param('id') id: string, @Body() dto: AssignRecruiterDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.assignRecruiter(id, dto.recruiterId, actor);
  }

  @Post(':id/accept')
  @RequirePermissions(Permission.REQUIREMENT_ACCEPT)
  @ApiOperation({ summary: 'Recruiter accepts an assignment (ASSIGNED → ACCEPTED)' })
  accept(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.accept(id, actor);
  }

  @Post(':id/decline')
  @RequirePermissions(Permission.REQUIREMENT_ACCEPT)
  @ApiOperation({ summary: 'Recruiter declines an assignment (ASSIGNED → OPEN)' })
  decline(@Param('id') id: string, @Body() dto: DeclineRequirementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.decline(id, dto.reason, actor);
  }

  @Post(':id/sourcing')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'Start sourcing (ACCEPTED → SOURCING)' })
  startSourcing(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.startSourcing(id, actor);
  }

  @Post(':id/hold')
  @RequirePermissions(Permission.REQUIREMENT_UPDATE)
  @ApiOperation({ summary: 'Put a requirement on hold' })
  hold(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.hold(id, actor);
  }

  @Post(':id/open')
  @RequirePermissions(Permission.REQUIREMENT_UPDATE)
  @ApiOperation({ summary: 'Reopen a requirement (DRAFT/ON_HOLD → OPEN)' })
  open(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.open(id, actor);
  }

  @Post(':id/close')
  @RequirePermissions(Permission.REQUIREMENT_CLOSE)
  @ApiOperation({ summary: 'Close a requirement' })
  close(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.close(id, actor);
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.REQUIREMENT_CLOSE)
  @ApiOperation({ summary: 'Cancel a requirement' })
  cancel(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.cancel(id, actor);
  }

  @Post(':id/authorize-end-client')
  @RequirePermissions(Permission.REQUIREMENT_ASSIGN)
  @ApiOperation({ summary: 'Authorize end-client identity exposure (RM/AM; business rule 10)' })
  authorizeEndClient(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.requirements.authorizeEndClientExposure(id, actor);
  }
}
