import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@rap/auth';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AiCallbackService } from './ai-callback.service';

class AiCallbackDto {
  @IsString() @MaxLength(128) jobId!: string;
  @IsString() @MaxLength(32) status!: string;
  @IsString() @MaxLength(128) idempotencyKey!: string;

  @IsOptional() @IsString() @MaxLength(32) agent?: string;
  @IsOptional() @IsString() @MaxLength(64) entityType?: string;
  @IsOptional() @IsString() @MaxLength(128) entityId?: string;
  @IsOptional() @IsObject() output?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(2000) error?: string;
  @IsOptional() @IsString() @MaxLength(64) startedAt?: string;
  @IsOptional() @IsString() @MaxLength(64) finishedAt?: string;
  @IsOptional() @IsInt() latencyMs?: number;
  @IsOptional() @IsInt() attempts?: number;
  @IsOptional() @IsString() @MaxLength(128) correlationId?: string;
}

/**
 * Inbound results from the external AI service (RAP §6).
 *
 * Service-to-service, not user-facing: it is `@Public()` with respect to the
 * JWT guard because the caller is the AI service, not a recruiter, and it
 * authenticates instead with the shared `AI_SERVICE_API_KEY` bearer token. The
 * secret is verified before anything is read from the body.
 *
 * Excluded from the public Swagger document — it is an internal integration
 * surface, and advertising it invites probing.
 */
@ApiTags('ai')
@Controller('ai')
export class AiCallbackController {
  constructor(private readonly callbacks: AiCallbackService) {}

  @Post('jobs/:id/callback')
  @Public()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  @ApiOperation({ summary: 'AI service job result callback (service-to-service)' })
  async receive(
    @Param('id') id: string,
    @Body() dto: AiCallbackDto,
    @Headers('authorization') authorization?: string,
  ) {
    if (!this.callbacks.verifySecret(authorization)) {
      // Deliberately does not distinguish "no key configured" from "wrong key".
      throw new ForbiddenException('Invalid AI service credentials.');
    }

    // The path is authoritative: a body claiming a different job must not be
    // able to write to one the caller did not address.
    const outcome = await this.callbacks.apply({ ...dto, jobId: id });

    if (outcome.duplicate) {
      // 409 is the AI client's signal that the result was already recorded; it
      // treats it as success and stops retrying.
      throw new ConflictException('Callback already recorded for this job.');
    }

    return {
      jobId: outcome.job.id,
      status: outcome.job.status,
      recorded: true,
    };
  }
}
