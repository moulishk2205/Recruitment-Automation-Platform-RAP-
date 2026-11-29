import { PrismaAuditLogRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Global, Module } from '@nestjs/common';
import { AUDIT_RECORDER } from '@rap/shared';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { AUDIT_LOG_REPOSITORY } from './domain/audit.repository';
import { InMemoryAuditRepository } from './adapters/in-memory-audit.repository';

/**
 * Global audit module. Any module can inject AUDIT_RECORDER to emit events
 * without importing this module. The AUDIT_LOG_REPOSITORY binding is swapped for
 * a Prisma-backed adapter when the database repository is wired.
 */
@Global()
@Module({
  controllers: [AuditController],
  providers: [
    AuditService,
    repositoryProvider(AUDIT_LOG_REPOSITORY, InMemoryAuditRepository, PrismaAuditLogRepository),
    { provide: AUDIT_RECORDER, useExisting: AuditService },
  ],
  exports: [AuditService, AUDIT_RECORDER],
})
export class AuditModule {}
