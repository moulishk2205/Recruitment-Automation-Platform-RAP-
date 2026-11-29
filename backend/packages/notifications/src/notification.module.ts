import { PrismaNotificationRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Global, Module } from '@nestjs/common';
import { InMemoryNotificationRepository } from './adapters/in-memory-notification.repository';
import { NOTIFICATION_REPOSITORY } from './domain/notification.repository';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

/**
 * Global notifications module (RAP §5I). Exposes NotificationService so any
 * domain module can request a notification (event-driven) without importing this
 * module. NOTIFICATION_REPOSITORY → in-memory dev adapter (swap for Prisma/Redis).
 */
@Global()
@Module({
  controllers: [NotificationController],
  providers: [
    NotificationService,
    repositoryProvider(NOTIFICATION_REPOSITORY, InMemoryNotificationRepository, PrismaNotificationRepository),
  ],
  exports: [NotificationService],
})
export class NotificationsModule {}
