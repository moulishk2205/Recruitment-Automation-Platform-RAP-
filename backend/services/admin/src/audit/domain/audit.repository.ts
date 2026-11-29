import { AuditRecord, PaginatedResult } from '@rap/shared';

export interface FindAuditOptions {
  page: number;
  pageSize: number;
  action?: string;
  actorId?: string;
  targetId?: string;
  targetType?: string;
  from?: string;
  to?: string;
}

export interface AuditLogRepository {
  append(record: AuditRecord): Promise<void>;
  list(options: FindAuditOptions): Promise<PaginatedResult<AuditRecord>>;
}

export const AUDIT_LOG_REPOSITORY = Symbol('AUDIT_LOG_REPOSITORY');
