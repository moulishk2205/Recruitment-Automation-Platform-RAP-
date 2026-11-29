import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import {
  CreateOfferDto,
  ListOffersQueryDto,
  OfferDecisionDto,
} from './dto/offer.dto';
import { OffersService } from './offers.service';

@ApiTags('offers')
@ApiBearerAuth('access-token')
@Controller('offers')
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Post()
  @RequirePermissions(Permission.OFFER_CREATE)
  @ApiOperation({ summary: 'Extend an offer to a candidate (RAP rule 17)' })
  create(@Body() dto: CreateOfferDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.offers.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.OFFER_READ)
  @ApiOperation({ summary: 'List offers (paginated; bare array + X-Total-* headers)' })
  list(@Query() query: ListOffersQueryDto) {
    return this.offers.list({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      candidateId: query.candidateId,
      requirementId: query.requirementId,
    });
  }

  @Get(':id')
  @RequirePermissions(Permission.OFFER_READ)
  @ApiOperation({ summary: 'Get an offer by id' })
  getById(@Param('id') id: string) {
    return this.offers.getById(id);
  }

  @Post(':id/accept')
  @RequirePermissions(Permission.OFFER_APPROVE)
  @ApiOperation({ summary: 'Accept an offer → PSA/W-9 workflow + placement + bi-weekly follow-ups' })
  accept(@Param('id') id: string, @Body() dto: OfferDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.offers.accept(id, dto, actor);
  }

  @Post(':id/decline')
  @RequirePermissions(Permission.OFFER_APPROVE)
  @ApiOperation({ summary: 'Decline an offer' })
  decline(@Param('id') id: string, @Body() dto: OfferDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.offers.decline(id, dto, actor);
  }

  @Post(':id/rescind')
  @RequirePermissions(Permission.OFFER_CREATE)
  @ApiOperation({ summary: 'Rescind an extended offer' })
  rescind(@Param('id') id: string, @Body() dto: OfferDecisionDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.offers.rescind(id, dto, actor);
  }
}
