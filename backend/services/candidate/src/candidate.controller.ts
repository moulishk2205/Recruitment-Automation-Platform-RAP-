import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { HttpStatus } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { AppException, ErrorCode, Permission } from '@rap/shared';
import { CandidateService } from './candidate.service';
import {
  CandidateProvenanceEntryDto,
  candidateProvenanceSchema,
} from './dto/candidate-provenance.dto';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { ListCandidatesQueryDto } from './dto/list-candidates.query.dto';
import { DedupCheckDto, UpdateCandidateDto, UpdateConsentDto } from './dto/update-candidate.dto';

@ApiTags('candidates')
@ApiBearerAuth('access-token')
@ApiExtraModels(CandidateProvenanceEntryDto)
@Controller('candidates')
export class CandidateController {
  constructor(private readonly candidates: CandidateService) {}

  @Post()
  @RequirePermissions(Permission.CANDIDATE_CREATE)
  @ApiOperation({ summary: 'Create a candidate profile' })
  create(@Body() dto: CreateCandidateDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.candidates.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: 'List/search candidates (bare array + X-Total-* headers)' })
  @ApiOkResponse({
    description: 'Candidates, each with source, sourceUrl, sourcedAt and provenance[].',
    schema: { type: 'array', items: candidateProvenanceSchema() },
  })
  list(@Query() query: ListCandidatesQueryDto) {
    return this.candidates.list(query);
  }

  @Post('dedup-check')
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: 'Check for duplicate candidates by email/phone/name' })
  dedup(@Body() dto: DedupCheckDto) {
    return this.candidates.dedupCheck(dto);
  }

  @Get(':id')
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: 'Get a candidate (sensitive fields require candidate:read_sensitive)' })
  @ApiOkResponse({
    description: 'The candidate, with source, sourceUrl, sourcedAt and provenance[].',
    schema: candidateProvenanceSchema(),
  })
  getById(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const canReadSensitive = user.permissions.includes(Permission.CANDIDATE_READ_SENSITIVE);
    return this.candidates.getById(id, canReadSensitive, user);
  }

  @Patch(':id')
  @RequirePermissions(Permission.CANDIDATE_UPDATE)
  @ApiOperation({ summary: 'Update a candidate profile' })
  update(@Param('id') id: string, @Body() dto: UpdateCandidateDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.candidates.update(id, dto, actor);
  }

  @Patch(':id/consent')
  @RequirePermissions(Permission.CANDIDATE_UPDATE)
  @ApiOperation({ summary: 'Update candidate consent & communication preferences' })
  consent(@Param('id') id: string, @Body() dto: UpdateConsentDto) {
    return this.candidates.updateConsent(id, dto);
  }

  @Post(':id/match')
  @RequirePermissions(Permission.AI_MATCH_VIEW)
  @ApiOperation({ summary: 'Request AI candidate↔requirement matching (delegates to AI service)' })
  match() {
    // Wired to the FastAPI AI client in Phase 6. Labelled contract until then.
    throw new AppException(
      ErrorCode.NOT_IMPLEMENTED,
      'AI matching is provided by the AI service (integrated in Phase 6).',
      { status: HttpStatus.NOT_IMPLEMENTED },
    );
  }
}
