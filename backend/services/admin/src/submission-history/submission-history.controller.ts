import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { RDB_ACCESS_TTL_SECONDS, RdbAccessService } from './rdb-access.service';
import { SubmissionHistoryService } from './submission-history.service';

/** Header carrying the 30-minute pass returned by POST .../unlock. */
export const RDB_ACCESS_HEADER = 'x-rdb-access';

export class UnlockRdbDto {
  @ApiProperty({ description: 'The Requirement Database passcode set by the owners.' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  passcode!: string;
}

/**
 * Requirement Database (RDB): historical client submissions for management.
 *
 * Two locks, both enforced here on the server:
 * 1. submission_history:view, which only ADMIN and SUPER_ADMIN hold;
 * 2. a separate RDB passcode, exchanged for a short pass sent as x-rdb-access.
 * The rows carry consultant names and pay rates, so every view is audited.
 */
@ApiTags('admin')
@ApiBearerAuth('access-token')
@Controller('admin/submission-history')
export class SubmissionHistoryController {
  constructor(
    private readonly history: SubmissionHistoryService,
    private readonly access: RdbAccessService,
  ) {}

  @Get('status')
  @RequirePermissions(Permission.SUBMISSION_HISTORY_READ)
  @ApiOperation({ summary: 'Whether an RDB passcode is set up, and how long an unlock lasts' })
  status() {
    return { configured: this.access.isConfigured(), unlockMinutes: RDB_ACCESS_TTL_SECONDS / 60 };
  }

  @Post('unlock')
  @HttpCode(HttpStatus.OK)
  // Tight limit on passcode guesses, on top of bcrypt's own cost.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions(Permission.SUBMISSION_HISTORY_READ)
  @ApiOperation({ summary: 'Exchange the RDB passcode for a 30-minute access pass' })
  unlock(@Body() dto: UnlockRdbDto, @CurrentUser() user: AuthenticatedUser) {
    return this.access.unlock(user, dto.passcode);
  }

  @Get()
  @RequirePermissions(Permission.SUBMISSION_HISTORY_READ)
  @ApiHeader({ name: RDB_ACCESS_HEADER, required: true, description: 'Pass from POST .../unlock' })
  @ApiOperation({ summary: 'All imported client-submission records, newest first' })
  async all(@CurrentUser() user: AuthenticatedUser, @Headers(RDB_ACCESS_HEADER) pass?: string) {
    await this.access.assertUnlocked(user, pass);
    const result = await this.history.all();
    await this.access.recordView(user, result.total);
    return result;
  }
}
