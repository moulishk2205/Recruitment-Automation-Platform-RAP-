import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import {
  CreateEscalationDto,
  CreateSlaPolicyDto,
  EscalationQueryDto,
  ResolveEscalationDto,
  SlaBreachQueryDto,
  UpdateSlaPolicyDto,
} from './operations.dto';
import { OperationsService } from './operations.service';

@ApiTags('operations')
@ApiBearerAuth('access-token')
@Controller('operations')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('sla-policies')
  @RequirePermissions(Permission.SLA_VIEW)
  @ApiOperation({ summary: 'List SLA policies' })
  listPolicies() {
    return this.operations.listPolicies();
  }

  @Post('sla-policies')
  @RequirePermissions(Permission.SLA_MANAGE)
  @ApiOperation({ summary: 'Create an SLA policy' })
  createPolicy(@Body() dto: CreateSlaPolicyDto) {
    return this.operations.createPolicy(dto);
  }

  @Patch('sla-policies/:id')
  @RequirePermissions(Permission.SLA_MANAGE)
  @ApiOperation({ summary: 'Update an SLA policy' })
  updatePolicy(@Param('id') id: string, @Body() dto: UpdateSlaPolicyDto) {
    return this.operations.updatePolicy(id, dto);
  }

  @Get('sla-breaches')
  @RequirePermissions(Permission.SLA_VIEW)
  @ApiOperation({ summary: 'List SLA breaches (?status,severity,ownerId)' })
  listBreaches(@Query() query: SlaBreachQueryDto) {
    return this.operations.listBreaches(query);
  }

  @Get('workload')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Per-recruiter workload the frontend cannot derive itself' })
  workload() {
    return this.operations.workload();
  }

  @Get('escalations')
  @RequirePermissions(Permission.ESCALATION_VIEW)
  @ApiOperation({ summary: 'List escalations (?status)' })
  listEscalations(@Query() query: EscalationQueryDto) {
    return this.operations.listEscalations(query);
  }

  @Post('escalations')
  @RequirePermissions(Permission.ESCALATION_MANAGE)
  @ApiOperation({ summary: 'Raise an escalation' })
  createEscalation(@Body() dto: CreateEscalationDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.operations.createEscalation(dto, actor);
  }

  @Post('escalations/:id/acknowledge')
  @RequirePermissions(Permission.ESCALATION_MANAGE)
  @ApiOperation({ summary: 'Acknowledge an escalation' })
  acknowledge(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.operations.acknowledgeEscalation(id, actor);
  }

  @Post('escalations/:id/resolve')
  @RequirePermissions(Permission.ESCALATION_MANAGE)
  @ApiOperation({ summary: 'Resolve an escalation' })
  resolve(@Param('id') id: string, @Body() dto: ResolveEscalationDto) {
    return this.operations.resolveEscalation(id, dto.resolution);
  }
}
