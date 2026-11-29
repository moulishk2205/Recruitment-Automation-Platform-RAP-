import { repositoryProvider } from '@rap/persistence/repository-provider';
import { PrismaUserRepository } from '@rap/persistence';
import { Module } from '@nestjs/common';
import { InMemoryUserRepository } from './adapters/in-memory-user.repository';
import { USER_REPOSITORY } from './domain/user.repository';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/**
 * Users feature module (RAP §5B).
 *
 * USER_REPOSITORY is bound to the in-memory dev adapter; swap for the Prisma
 * adapter (owned by the database repository) when PERSISTENCE_DRIVER=prisma.
 * UsersService is exported for the Auth flow to verify credentials.
 */
@Module({
  controllers: [UsersController],
  providers: [UsersService, repositoryProvider(USER_REPOSITORY, InMemoryUserRepository, PrismaUserRepository)],
  exports: [UsersService],
})
export class UsersModule {}
