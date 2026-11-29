import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { PaginationQueryDto, Permission, Priority } from '@rap/shared';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { SupportService } from './support.service';
import { TicketStatus } from './domain/ticket.entity';

class CreateTicketDto {
  @ApiProperty() @IsString() subject!: string;
  @ApiProperty() @IsString() description!: string;
  @ApiPropertyOptional({ enum: Priority }) @IsOptional() @IsEnum(Priority) priority?: Priority;
}
class UpdateTicketDto {
  @ApiPropertyOptional() @IsOptional() @IsString() subject?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ enum: Priority }) @IsOptional() @IsEnum(Priority) priority?: Priority;
}
class AssignTicketDto {
  @ApiProperty() @IsString() assigneeId!: string;
}
class CommentDto {
  @ApiProperty() @IsString() body!: string;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() internal?: boolean;
}
class ResolveTicketDto {
  @ApiPropertyOptional() @IsOptional() @IsString() resolution?: string;
}
class ListTicketsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: TicketStatus }) @IsOptional() @IsEnum(TicketStatus) status?: TicketStatus;
  @ApiPropertyOptional({ enum: Priority }) @IsOptional() @IsEnum(Priority) priority?: Priority;
  @ApiPropertyOptional() @IsOptional() @IsString() assigneeId?: string;
}

@ApiTags('support')
@ApiBearerAuth('access-token')
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @RequirePermissions(Permission.TICKET_READ)
  @ApiOperation({ summary: 'Create a support ticket' })
  create(@Body() dto: CreateTicketDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.support.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.TICKET_READ)
  @ApiOperation({ summary: 'List tickets (?status,priority,assigneeId,search) — bare array + headers' })
  list(@Query() query: ListTicketsQueryDto) {
    return this.support.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.TICKET_READ)
  @ApiOperation({ summary: 'Get a ticket' })
  getById(@Param('id') id: string) {
    return this.support.getById(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Update a ticket' })
  update(@Param('id') id: string, @Body() dto: UpdateTicketDto) {
    return this.support.update(id, dto);
  }

  @Post(':id/assign')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Assign a ticket' })
  assign(@Param('id') id: string, @Body() dto: AssignTicketDto) {
    return this.support.assign(id, dto.assigneeId);
  }

  @Post(':id/escalate')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Escalate a ticket' })
  escalate(@Param('id') id: string) {
    return this.support.escalate(id);
  }

  @Post(':id/resolve')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Resolve a ticket' })
  resolve(@Param('id') id: string, @Body() dto: ResolveTicketDto) {
    return this.support.resolve(id, dto.resolution);
  }

  @Post(':id/reopen')
  @RequirePermissions(Permission.TICKET_MANAGE)
  @ApiOperation({ summary: 'Reopen a resolved ticket' })
  reopen(@Param('id') id: string) {
    return this.support.reopen(id);
  }

  @Post(':id/comments')
  @RequirePermissions(Permission.TICKET_READ)
  @ApiOperation({ summary: 'Add a comment (set internal:true for staff-only notes)' })
  comment(@Param('id') id: string, @Body() dto: CommentDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.support.addComment(id, dto.body, dto.internal ?? false, actor);
  }
}

@ApiTags('support')
@ApiBearerAuth('access-token')
@Controller('support')
export class SupportMetricsController {
  constructor(private readonly support: SupportService) {}

  @Get('metrics')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Support desk metrics' })
  metrics() {
    return this.support.metrics();
  }
}
