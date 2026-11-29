import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { PaginationQueryDto, Permission } from '@rap/shared';
import { IsEnum, IsObject, IsOptional, IsString } from 'class-validator';
import { AiJobService } from './ai-job.service';

const AGENTS = ['REQUIREMENT', 'SOURCING', 'RESUME', 'MATCHING', 'COMPLIANCE', 'COMMUNICATION', 'ANALYTICS'] as const;
type Agent = (typeof AGENTS)[number];

class CreateAiJobDto {
  @ApiProperty({ enum: AGENTS }) @IsEnum(AGENTS) agent!: Agent;
  @ApiProperty({ type: Object }) @IsObject() input!: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() entityType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() entityId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() promptVersionId?: string;
}
class ListAiJobsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: AGENTS }) @IsOptional() @IsEnum(AGENTS) agent?: Agent;
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() entityId?: string;
}
class CreatePromptDto {
  @ApiProperty({ enum: AGENTS }) @IsEnum(AGENTS) agent!: Agent;
  @ApiProperty() @IsString() name!: string;
  @ApiProperty() @IsString() body!: string;
}

@ApiTags('ai')
@ApiBearerAuth('access-token')
@Controller('ai')
export class AiJobController {
  constructor(private readonly ai: AiJobService) {}

  @Post('jobs')
  @RequirePermissions(Permission.AI_RUN)
  @ApiOperation({ summary: 'Dispatch an AI job to the agents service (never blocks; degrades to QUEUED)' })
  create(@Body() dto: CreateAiJobDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.ai.create(dto, actor);
  }

  @Get('jobs')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'List AI jobs (?status,agent,entityId)' })
  list(@Query() query: ListAiJobsQueryDto) {
    return this.ai.list(query);
  }

  @Get('jobs/:id')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'Get an AI job' })
  getById(@Param('id') id: string) {
    return this.ai.getById(id);
  }

  @Post('jobs/:id/retry')
  @RequirePermissions(Permission.AI_RUN)
  @ApiOperation({ summary: 'Retry a failed AI job' })
  retry(@Param('id') id: string) {
    return this.ai.retry(id);
  }

  @Get('prompts')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'List prompt templates' })
  prompts() {
    return this.ai.listTemplates();
  }

  @Post('prompts')
  @RequirePermissions(Permission.AI_MANAGE)
  @ApiOperation({ summary: 'Create a prompt template (with initial version)' })
  createPrompt(@Body() dto: CreatePromptDto) {
    return this.ai.createTemplate(dto);
  }

  @Get('prompts/:id/versions')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'List prompt versions' })
  versions(@Param('id') id: string) {
    return this.ai.versions(id);
  }
}

/** AI usage metrics under the analytics prefix (gap analysis §5.8). */
@ApiTags('ai')
@ApiBearerAuth('access-token')
@Controller('analytics')
export class AiUsageController {
  constructor(private readonly ai: AiJobService) {}

  @Get('ai-usage')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'AI execution metrics (tokens, latency, cost, success rate)' })
  usage() {
    return this.ai.metrics();
  }

  @Get('sourcing-effectiveness')
  /*
   * REPORT_VIEW, not ANALYTICS_READ.
   *
   * This panel sits on the recruiter's own dashboard, and the RECRUITER role
   * holds REPORT_VIEW but not ANALYTICS_READ — which is the permission the
   * recruiter dashboard endpoint itself uses. Gating on ANALYTICS_READ made the
   * panel 403 for the very users it is for.
   */
  @RequirePermissions(Permission.REPORT_VIEW)
  @ApiOperation({
    summary: 'Sourcing effectiveness derived from completed AI sourcing runs',
  })
  sourcingEffectiveness() {
    return this.ai.sourcingEffectiveness();
  }
}
