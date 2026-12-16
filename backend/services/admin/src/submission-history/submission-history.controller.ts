import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { SubmissionHistoryService } from './submission-history.service';

/**
 * Historical client submissions for management (admins and owners).
 * Gated by submission_history:view, which only ADMIN and SUPER_ADMIN hold:
 * the rows carry consultant names and pay rates.
 */
@ApiTags('admin')
@ApiBearerAuth('access-token')
@Controller('admin/submission-history')
export class SubmissionHistoryController {
  constructor(private readonly history: SubmissionHistoryService) {}

  @Get()
  @RequirePermissions(Permission.SUBMISSION_HISTORY_READ)
  @ApiOperation({ summary: 'All imported client-submission records, newest first' })
  all() {
    return this.history.all();
  }
}
