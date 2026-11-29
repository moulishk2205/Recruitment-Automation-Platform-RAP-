import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { CreateCandidateDto, ListCandidatesQueryDto, UpdateCandidateDto } from '@rap/candidate';
import { Permission } from '@rap/shared';
import { CandidateImportService, ImportUrlsDto } from '@rap/sourcing';
import { RequirementWorkspaceService } from './requirement-workspace.service';

/**
 * Requirement-scoped recruiter workspace (recruiter workflow v2, §5–§16).
 * Shares the `requirements` base path with the employer RequirementController;
 * all route tuples here are distinct (sub-resources), so there is no conflict.
 */
@ApiTags('requirements')
@ApiBearerAuth('access-token')
@Controller('requirements')
export class RequirementWorkspaceController {
  constructor(
    private readonly workspace: RequirementWorkspaceService,
    private readonly imports: CandidateImportService,
  ) {}

  // ---- Scoped candidates (§5, §6, §12) ----

  @Get(':reqId/candidates')
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: "A requirement's candidates only (bare array + X-Total-* headers)" })
  listCandidates(@Param('reqId') reqId: string, @Query() query: ListCandidatesQueryDto) {
    return this.workspace.listCandidates(reqId, query);
  }

  @Post(':reqId/candidates')
  @RequirePermissions(Permission.CANDIDATE_CREATE)
  @ApiOperation({ summary: 'Add a candidate to a requirement (dedups within the requirement)' })
  addCandidate(@Param('reqId') reqId: string, @Body() dto: CreateCandidateDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.workspace.addCandidate(reqId, dto, actor);
  }

  /**
   * Import candidates from public web pages a recruiter found themselves.
   *
   * Synchronous (at most five pages): the agents service fetches and parses
   * them, and the people found are saved exactly as a sourcing run saves its
   * results. Blocked job boards and pages that yield no candidate come back in
   * `skipped` with a reason.
   */
  @Post(':reqId/candidates/import-urls')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.CANDIDATE_CREATE)
  @ApiOperation({
    summary: 'Import candidates from 1–5 public web pages (source WEB)',
    description:
      'Returns { imported, created, updated, skipped[{ url, code, reason }] }. ' +
      '503 when the AI service is not configured.',
  })
  importFromUrls(
    @Param('reqId') reqId: string,
    @Body() dto: ImportUrlsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.imports.importUrls(reqId, dto.urls, actor);
  }

  @Get(':reqId/candidates/:candidateId')
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: 'Get a candidate within a requirement' })
  getCandidate(
    @Param('reqId') reqId: string,
    @Param('candidateId') candidateId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.workspace.getCandidate(
      reqId,
      candidateId,
      user.permissions.includes(Permission.CANDIDATE_READ_SENSITIVE),
      user,
    );
  }

  @Patch(':reqId/candidates/:candidateId')
  @RequirePermissions(Permission.CANDIDATE_UPDATE)
  @ApiOperation({ summary: 'Update a candidate within a requirement' })
  updateCandidate(
    @Param('reqId') reqId: string,
    @Param('candidateId') candidateId: string,
    @Body() dto: UpdateCandidateDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.workspace.updateCandidate(reqId, candidateId, dto, actor);
  }

  @Delete(':reqId/candidates/:candidateId')
  @RequirePermissions(Permission.CANDIDATE_UPDATE)
  @ApiOperation({ summary: 'Remove a candidate from a requirement' })
  removeCandidate(@Param('reqId') reqId: string, @Param('candidateId') candidateId: string) {
    return this.workspace.removeCandidate(reqId, candidateId);
  }

  // ---- AI sourcing (§7–§10, §16) ----

  @Post(':reqId/ai-job')
  @RequirePermissions(Permission.SOURCING_RUN)
  @ApiOperation({ summary: 'Run AI sourcing for the requirement (dispatches the full JD to agents)' })
  runSourcing(@Param('reqId') reqId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.workspace.runSourcing(reqId, actor);
  }

  @Get(':reqId/ai-job')
  @RequirePermissions(Permission.AI_MATCH_VIEW)
  @ApiOperation({ summary: 'Latest AI sourcing job for the requirement' })
  aiJob(@Param('reqId') reqId: string) {
    return this.workspace.aiJob(reqId);
  }

  @Get(':reqId/ai-job/history')
  @RequirePermissions(Permission.AI_MATCH_VIEW)
  @ApiOperation({ summary: 'Full sourcing run history for the requirement (§10)' })
  history(@Param('reqId') reqId: string) {
    return this.workspace.sourcingHistory(reqId);
  }

  @Get(':reqId/sourcing/status')
  @RequirePermissions(Permission.AI_MATCH_VIEW)
  @ApiOperation({ summary: 'Live sourcing progress/status for the requirement (§16)' })
  sourcingStatus(@Param('reqId') reqId: string) {
    return this.workspace.sourcingStatus(reqId);
  }
}
