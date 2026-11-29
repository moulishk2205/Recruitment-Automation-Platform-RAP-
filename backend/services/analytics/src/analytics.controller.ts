import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { IsEnum } from 'class-validator';
import { AnalyticsService } from './analytics.service';
import { DashboardQueryDto } from './dto/analytics.query.dto';

export enum ReportExportType {
  EEOC = 'EEOC',
  OFCCP = 'OFCCP',
  FUNNEL = 'FUNNEL',
  SOURCE_PERFORMANCE = 'SOURCE_PERFORMANCE',
}

class ExportRequestDto {
  @ApiProperty({ enum: ReportExportType })
  @IsEnum(ReportExportType)
  type!: ReportExportType;
}

@ApiTags('analytics')
@ApiBearerAuth('access-token')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('recruiter/dashboard')
  @RequirePermissions(Permission.REPORT_VIEW)
  @ApiOperation({ summary: 'Recruiter dashboard summary (DashboardSummary; consumed by the FE)' })
  recruiterDashboard(@CurrentUser() user: AuthenticatedUser, @Query() _query: DashboardQueryDto) {
    return this.analytics.recruiterDashboard(user);
  }

  @Get('admin/dashboard')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Platform-wide admin dashboard' })
  adminDashboard(@Query() _query: DashboardQueryDto) {
    return this.analytics.adminDashboard();
  }

  @Get('funnel')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Recruitment conversion funnel' })
  funnel() {
    return this.analytics.recruitmentFunnel();
  }

  @Get('source-performance')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Source performance breakdown' })
  sourcePerformance() {
    return this.analytics.sourcePerformance();
  }

  @Get('platform/overview')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Executive platform overview (§5.8)' })
  platformOverview() {
    return this.analytics.platformOverview();
  }

  @Get('platform/funnel')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Platform-wide hiring funnel' })
  platformFunnel() {
    return this.analytics.recruitmentFunnel();
  }

  @Get('organizations/:id')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Organization metrics' })
  orgMetrics(@Param('id') id: string) {
    return this.analytics.orgMetrics(id);
  }

  @Get('revenue')
  @RequirePermissions(Permission.BILLING_READ)
  @ApiOperation({ summary: 'Revenue metrics (invoiced / collected / outstanding)' })
  revenue() {
    return this.analytics.revenue();
  }

  @Get('security')
  @RequirePermissions(Permission.AUDIT_LOG_READ)
  @ApiOperation({ summary: 'Security metrics (failed logins, lockouts, MFA adoption)' })
  security() {
    return this.analytics.security();
  }

  @Get('compliance/eeoc')
  @RequirePermissions(Permission.COMPLIANCE_REPORT_READ)
  @ApiOperation({ summary: 'EEOC aggregate report (no individual-level data)' })
  eeoc() {
    return this.analytics.eeocReport();
  }

  @Get('compliance/ofccp')
  @RequirePermissions(Permission.COMPLIANCE_REPORT_READ)
  @ApiOperation({ summary: 'OFCCP audit-trail summary (federal-contractor compliance)' })
  ofccp() {
    return this.analytics.ofccpReport();
  }

  @Post('exports')
  @RequirePermissions(Permission.REPORT_EXPORT)
  @ApiOperation({ summary: 'Request an async report export (returns a job handle)' })
  requestExport(@Body() dto: ExportRequestDto) {
    return this.analytics.requestExport(dto.type);
  }
}
