import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireRoles } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Role } from '@rap/shared';
import { UpdateEmployerProfileDto } from './employer.dto';
import { EmployerService } from './employer.service';

@ApiTags('employers')
@ApiBearerAuth('access-token')
@RequireRoles(Role.EMPLOYER, Role.ACCOUNT_MANAGER, Role.ADMIN, Role.SUPER_ADMIN)
@Controller('employers')
export class EmployerController {
  constructor(private readonly employer: EmployerService) {}

  @Get('me/profile')
  @ApiOperation({ summary: "Current employer's company profile" })
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.employer.getMyProfile(user);
  }

  @Patch('me/profile')
  @ApiOperation({ summary: "Update the current employer's company profile" })
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateEmployerProfileDto) {
    return this.employer.updateMyProfile(user, dto);
  }

  @Get('me/dashboard')
  @ApiOperation({ summary: "Current employer's hiring dashboard (requirement metrics)" })
  dashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.employer.dashboard(user);
  }
}
