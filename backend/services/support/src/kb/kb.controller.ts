import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { PaginationQueryDto, Permission } from '@rap/shared';
import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';
import { KbService } from './kb.service';

class ListKbQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() category?: string;
}

class CreateArticleDto {
  @ApiProperty() @IsString() title!: string;
  @ApiProperty() @IsString() category!: string;
  @ApiProperty() @IsString() body!: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() published?: boolean;
}

class UpdateArticleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() body?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
}

@ApiTags('support')
@ApiBearerAuth('access-token')
@Controller('support/kb')
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Get()
  @ApiOperation({ summary: 'Search published knowledge-base articles (bare array + headers)' })
  list(@Query() query: ListKbQueryDto, @CurrentUser() user: AuthenticatedUser) {
    const canManage = user.permissions.includes(Permission.TICKET_MANAGE);
    return this.kb.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      category: query.category,
      includeUnpublished: canManage,
    });
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Get an article by slug' })
  getBySlug(@Param('slug') slug: string) {
    return this.kb.getBySlug(slug);
  }

  @Post()
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Create a knowledge-base article' })
  create(@Body() dto: CreateArticleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.kb.create(dto, actor);
  }

  @Patch(':id')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Update an article' })
  update(@Param('id') id: string, @Body() dto: UpdateArticleDto) {
    return this.kb.update(id, dto);
  }

  @Post(':id/publish')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Publish an article' })
  publish(@Param('id') id: string) {
    return this.kb.setPublished(id, true);
  }
}
