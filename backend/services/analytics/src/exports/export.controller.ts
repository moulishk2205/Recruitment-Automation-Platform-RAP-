import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { IsEnum, IsObject, IsOptional } from 'class-validator';
import { ExportService } from './export.service';

const TYPES = ['EEOC', 'OFCCP', 'FUNNEL', 'SOURCE_PERFORMANCE', 'PLATFORM_OVERVIEW', 'REVENUE'] as const;
const FORMATS = ['CSV', 'XLSX', 'JSON'] as const;

class CreateExportDto {
  @ApiProperty({ enum: TYPES }) @IsEnum(TYPES) type!: (typeof TYPES)[number];
  @ApiProperty({ enum: FORMATS }) @IsEnum(FORMATS) format!: (typeof FORMATS)[number];
  @ApiPropertyOptional({ type: Object }) @IsOptional() @IsObject() filters?: Record<string, unknown>;
}

@ApiTags('exports')
@ApiBearerAuth('access-token')
@Controller('exports')
export class ExportController {
  constructor(private readonly exports: ExportService) {}

  @Post()
  @RequirePermissions(Permission.REPORT_EXPORT)
  @ApiOperation({ summary: 'Request an async export; returns a job handle (§5.10)' })
  create(@Body() dto: CreateExportDto) {
    return this.exports.create(dto.type, dto.format, dto.filters);
  }

  @Get(':id')
  @RequirePermissions(Permission.REPORT_EXPORT)
  @ApiOperation({ summary: 'Poll export job status + download link' })
  getById(@Param('id') id: string) {
    return this.exports.getById(id);
  }

  @Get(':id/download')
  @RequirePermissions(Permission.REPORT_EXPORT)
  @ApiOperation({ summary: 'Download the generated export payload' })
  download(@Param('id') id: string) {
    return this.exports.download(id);
  }
}
