import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { AuditService } from './audit.service';
import { ListAuditQueryDto } from './dto/list-audit.query.dto';

@ApiTags('admin')
@ApiBearerAuth('access-token')
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions(Permission.AUDIT_LOG_READ)
  @ApiOperation({ summary: 'Query the audit trail (paginated; bare array + X-Total-* headers)' })
  list(@Query() query: ListAuditQueryDto) {
    return this.audit.list({
      page: query.page,
      pageSize: query.pageSize,
      action: query.action,
      actorId: query.actorId,
      targetId: query.targetId,
      targetType: query.targetType,
      from: query.from,
      to: query.to,
    });
  }
}
