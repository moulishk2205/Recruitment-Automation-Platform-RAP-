import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions, RequireRoles } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission, Role } from '@rap/shared';
import { CandidatePortalService } from './candidate-portal.service';
import { JobSearchQueryDto, SendMessageDto, UpdateMyProfileDto } from './candidate-portal.dto';

/**
 * Candidate self-service portal (BRD Candidate portal): own profile, job search,
 * application tracking, interviews, documents, and recruiter messaging. The
 * `/candidate/:id/messages` endpoints are the recruiter side of the thread.
 */
@ApiTags('candidate-portal')
@ApiBearerAuth('access-token')
@Controller('candidate')
export class CandidatePortalController {
  constructor(private readonly portal: CandidatePortalService) {}

  @Get('me/profile')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: "The candidate's own profile" })
  myProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myProfile(user);
  }

  @Patch('me/profile')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Update own profile' })
  updateMyProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateMyProfileDto) {
    return this.portal.updateMyProfile(user, dto);
  }

  @Get('me/dashboard')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Candidate self-service dashboard aggregate (§5.7)' })
  myDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.dashboard(user);
  }

  @Get('me/applications')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Track my applications across the pipeline' })
  myApplications(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myApplications(user);
  }

  @Get('me/offers')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'My offers' })
  myOffers(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myOffers(user);
  }

  @Get('me/timeline')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'My chronological application timeline' })
  myTimeline(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.timeline(user);
  }

  @Get('me/interviews')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'My scheduled interviews' })
  myInterviews(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myInterviews(user);
  }

  @Get('me/documents')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'My uploaded documents' })
  myDocuments(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myDocuments(user);
  }

  @Get('jobs')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Search open jobs (bare array + X-Total-* headers)' })
  jobs(@Query() query: JobSearchQueryDto) {
    return this.portal.searchJobs({ page: query.page, pageSize: query.pageSize, search: query.search });
  }

  @Get('jobs/:id')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Job detail' })
  jobDetail(@Param('id') id: string) {
    return this.portal.jobDetail(id);
  }

  @Post('jobs/:id/apply')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Apply to a job (creates a pipeline entry)' })
  apply(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.portal.apply(user, id);
  }

  @Get('me/messages')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'My message thread with my recruiter' })
  myMessages(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.myMessages(user);
  }

  @Post('me/messages')
  @RequireRoles(Role.CANDIDATE, Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Send a message to my recruiter' })
  sendMyMessage(@CurrentUser() user: AuthenticatedUser, @Body() dto: SendMessageDto) {
    return this.portal.sendMyMessage(user, dto.body);
  }

  // ---- Recruiter side of the thread ----

  @Get(':candidateId/messages')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: "Recruiter: read a candidate's message thread" })
  recruiterThread(@Param('candidateId') candidateId: string) {
    return this.portal.recruiterThread(candidateId);
  }

  @Post(':candidateId/messages')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: 'Recruiter: reply to a candidate' })
  recruiterReply(
    @Param('candidateId') candidateId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendMessageDto,
  ) {
    return this.portal.recruiterReply(candidateId, user, dto.body);
  }
}
