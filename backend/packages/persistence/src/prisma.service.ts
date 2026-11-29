import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { usingPrisma } from './repository-provider';

/**
 * Prisma connection to the RAP database (owned by RAP_DB).
 *
 * One client for the process. Prisma pools connections internally, so a second
 * instance would open a second pool against the same Postgres — which is how a
 * service quietly exhausts `max_connections` under load.
 *
 * The schema is the database team's; this repo only generates a client from it
 * (see `scripts/sync-prisma-schema.js`). Nothing here creates or alters tables.
 *
 * Connects only under `PERSISTENCE_DRIVER=prisma`. The provider is registered
 * globally so `PrismaService` can be injected anywhere, which means its
 * lifecycle hooks run even when every repository token is bound to an in-memory
 * adapter. Connecting unconditionally therefore made a database mandatory to
 * boot the app at all — including the e2e suite, which is explicitly designed
 * to run without one.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      // `warn`/`error` only: `query` logs every statement, and RAP queries carry
      // candidate PII in their parameters.
      log: [
        { emit: 'event', level: 'warn' },
        { emit: 'event', level: 'error' },
      ],
    });
  }

  async onModuleInit(): Promise<void> {
    if (!usingPrisma()) {
      this.logger.log(
        'PERSISTENCE_DRIVER != prisma — no database connection opened ' +
          '(in-memory adapters in use).',
      );
      return;
    }
    await this.$connect();
    this.logger.log('Connected to the RAP database.');
  }

  async onModuleDestroy(): Promise<void> {
    // Disconnect unconditionally and swallow: the engine handle must be
    // released even when we never connected, or jest reports open handles.
    await this.$disconnect().catch(() => undefined);
  }

  /** Liveness probe for `/health/ready`. Never throws. */
  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
