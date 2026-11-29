import { AppException, ErrorCode } from '@rap/shared';
import { HttpStatus } from '@nestjs/common';

/**
 * Structured error for outbound integration calls. Carries a
 * circuit-breaker-friendly `kind` so callers can decide retry/fallback without
 * parsing messages.
 */
export type IntegrationErrorKind = 'NOT_CONFIGURED' | 'TIMEOUT' | 'NETWORK' | 'HTTP' | 'UNKNOWN';

export class IntegrationError extends AppException {
  readonly kind: IntegrationErrorKind;
  readonly service: string;
  readonly upstreamStatus?: number;

  constructor(
    service: string,
    kind: IntegrationErrorKind,
    message: string,
    upstreamStatus?: number,
  ) {
    const code =
      kind === 'NOT_CONFIGURED'
        ? ErrorCode.INTEGRATION_NOT_CONFIGURED
        : kind === 'TIMEOUT'
          ? ErrorCode.INTEGRATION_TIMEOUT
          : ErrorCode.INTEGRATION_ERROR;
    super(code, `[${service}] ${message}`, { status: HttpStatus.BAD_GATEWAY });
    this.kind = kind;
    this.service = service;
    this.upstreamStatus = upstreamStatus;
  }

  get retryable(): boolean {
    return this.kind === 'TIMEOUT' || this.kind === 'NETWORK' || (this.upstreamStatus ?? 0) >= 500;
  }
}
