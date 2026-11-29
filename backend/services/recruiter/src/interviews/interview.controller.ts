import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { InterviewService } from './interview.service';
import {
  InterviewFeedbackDto,
  ListInterviewsQueryDto,
  RequestInterviewDto,
  RescheduleInterviewDto,
  ScheduleInterviewDto,
} from './dto/interview.dto';

@ApiTags('interviews')
@ApiBearerAuth('access-token')
@Controller('interviews')
export class InterviewController {
  constructor(private readonly interviews: InterviewService) {}

  @Get()
  @RequirePermissions(Permission.INTERVIEW_READ)
  @ApiOperation({ summary: 'List interviews (bare array + X-Total-* headers)' })
  list(@Query() query: ListInterviewsQueryDto) {
    return this.interviews.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.INTERVIEW_READ)
  @ApiOperation({ summary: 'Get an interview' })
  getById(@Param('id') id: string) {
    return this.interviews.getById(id);
  }

  @Post('request')
  @RequirePermissions(Permission.INTERVIEW_SCHEDULE)
  @ApiOperation({ summary: 'Request an interview' })
  request(@Body() dto: RequestInterviewDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.request(dto, actor);
  }

  @Post('schedule')
  @RequirePermissions(Permission.INTERVIEW_SCHEDULE)
  @ApiOperation({ summary: 'Schedule an interview (emits reminder events)' })
  schedule(@Body() dto: ScheduleInterviewDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.schedule(dto, actor);
  }

  @Post(':id/confirm')
  @RequirePermissions(Permission.INTERVIEW_SCHEDULE)
  @ApiOperation({ summary: 'Confirm a scheduled interview' })
  confirm(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.confirm(id, actor);
  }

  @Post(':id/reschedule')
  @RequirePermissions(Permission.INTERVIEW_SCHEDULE)
  @ApiOperation({ summary: 'Reschedule an interview' })
  reschedule(@Param('id') id: string, @Body() dto: RescheduleInterviewDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.reschedule(id, dto, actor);
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.INTERVIEW_CANCEL)
  @ApiOperation({ summary: 'Cancel an interview' })
  cancel(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.cancel(id, actor);
  }

  @Post(':id/outcome')
  @RequirePermissions(Permission.INTERVIEW_FEEDBACK)
  @ApiOperation({ summary: 'Record interview outcome + feedback' })
  outcome(@Param('id') id: string, @Body() dto: InterviewFeedbackDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.interviews.recordOutcome(id, dto, actor);
  }
}
