import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';
import { AiSourcingRunService } from './ai-sourcing-run.service';
import {
  RESUME_UPLOAD_SCHEMA,
  ResumeInboxUploadDto,
} from './candidate-import/candidate-import.dto';
import {
  CandidateImportService,
  UploadedResumeFile,
} from './candidate-import/candidate-import.service';
import { ResumeFilesInterceptor } from './candidate-import/resume-files.interceptor';
import { SourcingService } from './sourcing.service';

class CreateSourcingRequestDto {
  @ApiProperty() @IsString() requirementId!: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sources?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() note?: string;
}

class StartRunDto {
  @ApiPropertyOptional({ enum: ['all', 'pool'], description: 'pool = rank only people already in RAP' })
  @IsOptional()
  @IsIn(['all', 'pool'])
  scope?: 'all' | 'pool';

  @ApiPropertyOptional({ type: [String], description: 'With scope=pool: only these candidates' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  candidateIds?: string[];
}

class MatchRequestDto {
  @ApiProperty() @IsString() requirementId!: string;
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  candidateIds!: string[];
}

@ApiTags('sourcing')
@ApiBearerAuth('access-token')
@Controller('sourcing')
export class SourcingController {
  constructor(
    private readonly sourcing: SourcingService,
    private readonly runs: AiSourcingRunService,
    private readonly imports: CandidateImportService,
  ) {}

  /**
   * Start an AI sourcing run. Returns immediately with a job id; the AI
   * service reports completion through the callback endpoint. The UI tracks
   * the real job rather than simulating progress.
   */
  @Post('requirements/:id/start')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'Start an AI sourcing run for a requirement (async)' })
  startRun(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: StartRunDto = {},
  ) {
    return this.runs.start(id, actor, { scope: body?.scope, candidateIds: body?.candidateIds });
  }

  /** Latest sourcing job for a requirement, or null when none has run. */
  @Get('requirements/:id/status')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'Latest AI sourcing job state for a requirement' })
  runStatus(@Param('id') id: string) {
    return this.runs.latestForRequirement(id);
  }

  @Post('requests')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'Create a sourcing request (internal DB searched first)' })
  create(@Body() dto: CreateSourcingRequestDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.sourcing.createRequest(dto.requirementId, { sources: dto.sources, note: dto.note }, actor);
  }

  @Get('requests')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'List sourcing requests for a requirement' })
  list(@Query('requirementId') requirementId: string) {
    return this.sourcing.listByRequirement(requirementId);
  }

  @Post('boolean-search')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'Generate a Boolean search (AI when configured; deterministic fallback)' })
  boolean(@Body('requirementId') requirementId: string) {
    return this.sourcing.generateBooleanSearch(requirementId);
  }

  @Post('match')
  @RequirePermissions(Permission.AI_MATCH_VIEW)
  @ApiOperation({ summary: 'Trigger AI candidate matching (recommendations only)' })
  match(@Body() dto: MatchRequestDto) {
    return this.sourcing.requestMatch(dto.requirementId, dto.candidateIds);
  }

  /**
   * Add resumes a recruiter downloaded themselves (from email, or from Monster
   * or Dice in their own browser) to the resume inbox. They are picked up by
   * the next sourcing run; nothing is parsed or saved as a candidate here.
   */
  @Post('resume-inbox')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.CANDIDATE_CREATE)
  @UseInterceptors(ResumeFilesInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: RESUME_UPLOAD_SCHEMA })
  @ApiOperation({
    summary: 'Upload resumes to the resume inbox (picked up by the next sourcing run)',
    description:
      'Returns { saved, duplicates, rejected }. A file of an unsupported type, or an empty ' +
      'one, is listed in `rejected` and not stored; the others are still saved.',
  })
  uploadResumes(@Body() dto: ResumeInboxUploadDto, @UploadedFiles() files?: UploadedResumeFile[]) {
    return this.imports.uploadResumes(dto.source, files ?? []);
  }
}
