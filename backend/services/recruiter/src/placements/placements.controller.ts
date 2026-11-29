import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { FollowUpDto, ListPlacementsQueryDto } from './dto/offer.dto';
import { PlacementsService } from './placements.service';

@ApiTags('placements')
@ApiBearerAuth('access-token')
@Controller('placements')
export class PlacementsController {
  constructor(private readonly placements: PlacementsService) {}

  @Get()
  @RequirePermissions(Permission.OFFER_READ)
  @ApiOperation({ summary: 'List placements (paginated; bare array + X-Total-* headers)' })
  list(@Query() query: ListPlacementsQueryDto) {
    return this.placements.list({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      candidateId: query.candidateId,
    });
  }

  @Get(':id')
  @RequirePermissions(Permission.OFFER_READ)
  @ApiOperation({ summary: 'Get a placement by id' })
  getById(@Param('id') id: string) {
    return this.placements.getById(id);
  }

  @Post(':id/follow-up')
  @RequirePermissions(Permission.OFFER_CREATE)
  @ApiOperation({ summary: 'Log a bi-weekly follow-up call (RAP rule 18)' })
  logFollowUp(@Param('id') id: string, @Body() dto: FollowUpDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.placements.logFollowUp(id, dto.note, actor);
  }
}
