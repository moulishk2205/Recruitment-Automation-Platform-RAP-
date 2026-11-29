import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MasterDataService } from './master-data.service';

/**
 * Master-data / configuration read API (RAP §5B, §8 /admin).
 * Authenticated users of any portal may read these reference lists; editing
 * (config management) is gated by config:manage in a later write API.
 */
@ApiTags('admin')
@ApiBearerAuth('access-token')
@Controller('admin/master-data')
export class MasterDataController {
  constructor(private readonly masterData: MasterDataService) {}

  @Get()
  @ApiOperation({ summary: 'All master data in one payload' })
  all() {
    return this.masterData.all();
  }

  @Get('visa-types')
  @ApiOperation({ summary: 'Visa / work-authorization catalogue' })
  visaTypes() {
    return this.masterData.visaTypes();
  }

  @Get('tax-terms')
  @ApiOperation({ summary: 'Tax terms + eligibility matrix (W2 / C2C / 1099)' })
  taxTerms() {
    return this.masterData.taxTerms();
  }

  @Get('skills')
  @ApiOperation({ summary: 'Skills taxonomy' })
  skills() {
    return this.masterData.skills();
  }

  @Get('job-categories')
  @ApiOperation({ summary: 'Job categories' })
  jobCategories() {
    return this.masterData.jobCategories();
  }

  @Get('states')
  @ApiOperation({ summary: 'US states / territories with time zones' })
  states() {
    return this.masterData.states();
  }

  @Get('time-zones')
  @ApiOperation({ summary: 'Supported IANA time zones' })
  timeZones() {
    return this.masterData.timeZones();
  }
}
