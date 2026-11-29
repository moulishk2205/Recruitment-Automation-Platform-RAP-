import { Body, Controller, Get, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireRoles } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Role } from '@rap/shared';
import { RecruiterService } from './recruiter.service';
import { MyRequirementsQueryDto, UpdateRecruiterProfileDto } from './recruiter.dto';

@ApiTags('recruiters')
@ApiBearerAuth('access-token')
@RequireRoles(
  Role.RECRUITER,
  Role.RESOURCE_MANAGER,
  Role.ACCOUNT_MANAGER,
  Role.ADMIN,
  Role.SUPER_ADMIN,
)
@Controller('recruiters')
export class RecruiterController {
  constructor(private readonly recruiter: RecruiterService) {}

  @Get('me/profile')
  @ApiOperation({ summary: "Current recruiter's profile" })
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.recruiter.getMyProfile(user);
  }

  @Patch('me/profile')
  @ApiOperation({ summary: "Update the current recruiter's profile" })
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateRecruiterProfileDto) {
    return this.recruiter.updateMyProfile(user, dto);
  }

  @Get('me/requirements')
  @ApiOperation({ summary: 'Requirements assigned to the current recruiter (bare array + headers)' })
  myRequirements(@CurrentUser() user: AuthenticatedUser, @Query() query: MyRequirementsQueryDto) {
    return this.recruiter.myRequirements(user, query);
  }

  @Get('me/dashboard')
  @ApiOperation({ summary: "Current recruiter's dashboard summary" })
  dashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.recruiter.dashboard(user);
  }

  @Get('me/performance')
  @ApiOperation({ summary: "Current recruiter's performance metrics" })
  performance(@CurrentUser() user: AuthenticatedUser) {
    return this.recruiter.performance(user);
  }
}
