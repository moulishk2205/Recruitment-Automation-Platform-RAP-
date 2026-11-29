import { Provider, Type } from '@nestjs/common';

/**
 * True when the app is configured to use the real database.
 *
 * Read from the environment rather than injected config because provider
 * selection happens at module-definition time, before the DI container — and
 * therefore before `AppConfigService` — exists.
 *
 * Tests always run on the in-memory adapters, whatever a developer's local
 * `.env` says. The suite is written to need no database, and silently binding
 * it to Postgres because someone had `PERSISTENCE_DRIVER=prisma` set would make
 * the tests fail for a reason that has nothing to do with the code under test.
 */
export function usingPrisma(): boolean {
  if (process.env.NODE_ENV === 'test') return false;
  return (process.env.PERSISTENCE_DRIVER ?? 'memory').trim().toLowerCase() === 'prisma';
}

/**
 * Bind a repository token to the right adapter for the configured driver.
 *
 * Each domain module keeps declaring its own repository — ownership stays with
 * the domain — but the *implementation* follows `PERSISTENCE_DRIVER`:
 *
 * ```ts
 * providers: [
 *   CandidateService,
 *   repositoryProvider(CANDIDATE_REPOSITORY, InMemoryCandidateRepository, PrismaCandidateRepository),
 * ]
 * ```
 *
 * A module-local provider takes precedence over a global one in Nest, so this
 * has to happen here rather than by exporting the Prisma adapters from a global
 * module and hoping they win — they would not.
 *
 * When no Prisma adapter is supplied the in-memory one is used regardless of
 * driver. That is how the domains without database-backed repositories yet
 * (billing, tickets, KB, SLA) keep working instead of failing to resolve.
 */
export function repositoryProvider(
  token: symbol,
  memoryClass: Type<unknown>,
  prismaClass?: Type<unknown>,
): Provider {
  return {
    provide: token,
    useClass: usingPrisma() && prismaClass ? prismaClass : memoryClass,
  };
}
