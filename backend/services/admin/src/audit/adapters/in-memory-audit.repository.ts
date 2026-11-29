import { Injectable } from '@nestjs/common';
import { AuditRecord, InMemoryStore, PaginatedResult } from '@rap/shared';
import { AuditLogRepository, FindAuditOptions } from '../domain/audit.repository';

@Injectable()
export class InMemoryAuditRepository implements AuditLogRepository {
  private readonly store = new InMemoryStore<AuditRecord>();

  async append(record: AuditRecord): Promise<void> {
    this.store.create(record);
  }

  async list(options: FindAuditOptions): Promise<PaginatedResult<AuditRecord>> {
    const predicate = (r: AuditRecord): boolean => {
      if (options.action && r.action !== options.action) return false;
      if (options.actorId && r.actorId !== options.actorId) return false;
      if (options.targetId && r.targetId !== options.targetId) return false;
      if (options.targetType && r.targetType !== options.targetType) return false;
      if (options.from && r.timestamp < options.from) return false;
      if (options.to && r.timestamp > options.to) return false;
      return true;
    };
    // Newest first.
    const compare = (a: AuditRecord, b: AuditRecord): number =>
      a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
