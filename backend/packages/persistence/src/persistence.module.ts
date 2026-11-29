import { Global, Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { PrismaAiJobRepository, PrismaAISourcingJobRepository, PrismaPromptRepository } from './repositories/prisma-ai-job.repository';
import { PrismaCandidateRepository } from './repositories/prisma-candidate.repository';
import { PrismaRequirementRepository } from './repositories/prisma-requirement.repository';
import { PrismaSubmissionRepository } from './repositories/prisma-submission.repository';
import { PrismaUserRepository } from './repositories/prisma-user.repository';
import { usingPrisma } from './repository-provider';

/**
 * Database access for the whole application.
 *
 * Global, so `PrismaService` and the repository classes resolve anywhere without
 * each domain module importing this one.
 *
 * **This module does not bind repository tokens.** Each domain module owns its
 * own token and selects an adapter with `repositoryProvider(...)`, because a
 * module-local provider takes precedence over a global one in Nest — binding
 * here would be silently overridden. Binding tokens here also required
 * `require()`ing the domain packages, which closed an import cycle
 * (domain -> persistence -> domain) and left `repositoryProvider` undefined at
 * module-definition time.
 */
@Global()
@Module({
  providers: [
    PrismaService,
    // Exported as classes so domain modules can name them in their own
    // `repositoryProvider(...)` bindings.
    PrismaUserRepository,
    PrismaCandidateRepository,
    PrismaRequirementRepository,
    PrismaSubmissionRepository,
    PrismaAiJobRepository,
    PrismaAISourcingJobRepository,
    PrismaPromptRepository,
  ],
  exports: [
    PrismaService,
    PrismaUserRepository,
    PrismaCandidateRepository,
    PrismaRequirementRepository,
    PrismaSubmissionRepository,
    PrismaAiJobRepository,
    PrismaAISourcingJobRepository,
    PrismaPromptRepository,
  ],
})
export class PersistenceModule implements OnModuleInit {
  private readonly logger = new Logger(PersistenceModule.name);

  onModuleInit(): void {
    if (usingPrisma()) {
      this.logger.log(
        'PERSISTENCE_DRIVER=prisma — all domain repositories are backed by ' +
          'PostgreSQL (RAP_DB).',
      );
      this.logger.log(
        'Intentionally not database-backed: REFRESH_TOKEN_STORE (no table in ' +
          'RAP_DB by design; belongs in Redis with a TTL). A restart therefore ' +
          'ends open sessions but loses no business data.',
      );
      if (!process.env.DATABASE_URL?.trim()) {
        // Loud, because the alternative is a deployment that believes it is
        // durable while every write lands in a Map.
        throw new Error(
          'PERSISTENCE_DRIVER=prisma requires DATABASE_URL (see .env.example).',
        );
      }
    } else {
      this.logger.warn(
        'PERSISTENCE_DRIVER=memory — in-memory adapters in use; all data is lost ' +
          'on restart. Set PERSISTENCE_DRIVER=prisma to use the real database.',
      );
    }
  }
}
