import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions, RequireRoles } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission, Role } from '@rap/shared';
import { SubmissionService } from './submission.service';
import {
  CreateSubmissionDto,
  ListSubmissionsQueryDto,
  RmDecisionDto,
} from './dto/submission.dto';

@ApiTags('submissions')
@ApiBearerAuth('access-token')
@Controller('submissions')
export class SubmissionController {
  constructor(private readonly submissions: SubmissionService) {}

  @Post()
  @RequirePermissions(Permission.SUBMISSION_CREATE)
  @ApiOperation({ summary: 'Create a submission draft' })
  create(@Body() dto: CreateSubmissionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.createDraft(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.SUBMISSION_READ)
  @ApiOperation({ summary: 'List submissions (bare array + X-Total-* headers)' })
  list(@Query() query: ListSubmissionsQueryDto) {
    return this.submissions.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.SUBMISSION_READ)
  @ApiOperation({ summary: 'Get a submission' })
  getById(@Param('id') id: string) {
    return this.submissions.getById(id);
  }

  @Get(':id/timeline')
  @RequirePermissions(Permission.SUBMISSION_READ)
  @ApiOperation({ summary: 'Immutable submission timeline' })
  timeline(@Param('id') id: string) {
    return this.submissions.timeline(id);
  }

  @Post(':id/compliance-precheck')
  @RequirePermissions(Permission.SUBMISSION_CREATE)
  @ApiOperation({ summary: 'Run the compliance precheck (informational)' })
  precheck(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.runCompliancePrecheck(id, actor);
  }

  @Post(':id/submit-to-rm')
  @RequirePermissions(Permission.SUBMISSION_CREATE)
  @ApiOperation({ summary: 'Submit to Resource Manager (enforces compliance; AM excluded)' })
  submitToRM(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.submitToRM(id, actor);
  }

  @Post(':id/rm/approve')
  @RequirePermissions(Permission.SUBMISSION_APPROVE)
  @RequireRoles(Role.RESOURCE_MANAGER, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'RM approves the submission (RM only)' })
  rmApprove(@Param('id') id: string, @Body() dto: RmDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.rmApprove(id, dto.notes, actor);
  }

  @Post(':id/rm/reject')
  @RequirePermissions(Permission.SUBMISSION_APPROVE)
  @RequireRoles(Role.RESOURCE_MANAGER, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'RM rejects the submission (RM only)' })
  rmReject(@Param('id') id: string, @Body() dto: RmDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.rmReject(id, dto.notes, actor);
  }

  @Post(':id/rm/request-changes')
  @RequirePermissions(Permission.SUBMISSION_REVIEW)
  @RequireRoles(Role.RESOURCE_MANAGER, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'RM requests changes (RM only)' })
  rmRequestChanges(@Param('id') id: string, @Body() dto: RmDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.rmRequestChanges(id, dto.notes, actor);
  }

  @Post(':id/am/submit-to-client')
  @RequirePermissions(Permission.SUBMISSION_CLIENT_SUBMIT)
  @RequireRoles(Role.ACCOUNT_MANAGER, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'AM submits the approved candidate to the client (AM only)' })
  amSubmit(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.amSubmitToClient(id, actor);
  }

  @Post(':id/withdraw')
  @RequirePermissions(Permission.SUBMISSION_CREATE)
  @ApiOperation({ summary: 'Withdraw a submission' })
  withdraw(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.submissions.withdraw(id, actor);
  }
}
