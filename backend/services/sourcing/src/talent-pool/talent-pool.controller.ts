import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { TalentPoolService } from './talent-pool.service';

@ApiTags('talent-pool')
@ApiBearerAuth('access-token')
@Controller('talent-pool')
export class TalentPoolController {
  constructor(private readonly pool: TalentPoolService) {}

  @Get()
  @RequirePermissions(Permission.CANDIDATE_READ)
  @ApiOperation({ summary: 'Everyone RAP has found, one entry per person, with the requirements they match' })
  @ApiQuery({ name: 'search', required: false })
  list(@Query('search') search?: string) {
    return this.pool.list(search);
  }
}
