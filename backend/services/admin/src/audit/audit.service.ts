import { Inject, Injectable } from '@nestjs/common';
import { RapLogger, redact } from '@rap/logger';
import {
  AuditEvent,
  AuditRecord,
  AuditRecorder,
  generateId,
  PaginatedResult,
  RequestContextStore,
} from '@rap/shared';
import {
  AUDIT_LOG_REPOSITORY,
  AuditLogRepository,
  FindAuditOptions,
} from './domain/audit.repository';

/**
 * Records audit events and serves the audit read API (RAP §5B, §12).
 *
 * Recording is best-effort: a failure here must never break the business
 * request, so `record()` swallows and logs its own errors. Metadata is redacted
 * to keep secrets/PII out of the audit trail.
 */
@Injectable()
export class AuditService implements AuditRecorder {
  constructor(
    @Inject(AUDIT_LOG_REPOSITORY) private readonly repo: AuditLogRepository,
    private readonly logger: RapLogger,
  ) {}

  async record(event: AuditEvent): Promise<void> {
    try {
      const ctx = RequestContextStore.get();
      const record: AuditRecord = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        correlationId: event.correlationId ?? ctx?.correlationId,
        ip: event.ip ?? ctx?.ip,
        actorId: event.actorId ?? ctx?.userId ?? null,
        actorRoles: event.actorRoles ?? ctx?.roles,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        // D1: always emit an explicit boolean so clients never have to guess
        // (absent previously defaulted to `true` on the frontend).
        success: event.success ?? true,
        metadata: event.metadata ? redact(event.metadata) : undefined,
      };
      await this.repo.append(record);
    } catch (error) {
      this.logger.error(
        `Failed to record audit event ${event.action}`,
        error instanceof Error ? error.stack : undefined,
        'AuditService',
      );
    }
  }

  list(options: FindAuditOptions): Promise<PaginatedResult<AuditRecord>> {
    return this.repo.list(options);
  }
}
