import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { PipelineService } from './pipeline.service';
import {
  AddNoteDto,
  CreatePipelineEntryDto,
  ListPipelineQueryDto,
  ScreeningResultDto,
  TransitionStageDto,
} from './dto/pipeline.dto';

@ApiTags('pipeline')
@ApiBearerAuth('access-token')
@Controller('pipeline')
export class PipelineController {
  constructor(private readonly pipeline: PipelineService) {}

  @Post()
  @RequirePermissions(Permission.PIPELINE_MOVE)
  @ApiOperation({ summary: 'Add a candidate to a requirement pipeline' })
  create(@Body() dto: CreatePipelineEntryDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pipeline.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.PIPELINE_READ)
  @ApiOperation({ summary: 'List pipeline cards (filter by requirement/candidate/stage)' })
  list(@Query() query: ListPipelineQueryDto) {
    return this.pipeline.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.PIPELINE_READ)
  @ApiOperation({ summary: 'Get a pipeline entry' })
  getById(@Param('id') id: string) {
    return this.pipeline.getById(id);
  }

  @Patch(':id/stage')
  @RequirePermissions(Permission.PIPELINE_MOVE)
  @ApiOperation({ summary: 'Transition a pipeline entry to a new stage (validated)' })
  transition(@Param('id') id: string, @Body() dto: TransitionStageDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pipeline.transition(id, dto, actor);
  }

  @Post(':id/backup')
  @RequirePermissions(Permission.PIPELINE_MOVE)
  @ApiOperation({ summary: 'Mark a pipeline entry as backup' })
  markBackup(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.pipeline.markBackup(id, actor);
  }

  @Post(':id/notes')
  @RequirePermissions(Permission.PIPELINE_MOVE)
  @ApiOperation({ summary: 'Add a note (audited) to a pipeline entry' })
  addNote(@Param('id') id: string, @Body() dto: AddNoteDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pipeline.addNote(id, dto.text, actor);
  }

  @Post(':id/screening')
  @RequirePermissions(Permission.PIPELINE_MOVE)
  @ApiOperation({ summary: 'Record a screening result' })
  screening(@Param('id') id: string, @Body() dto: ScreeningResultDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pipeline.addScreeningResult(id, dto, actor);
  }
}
