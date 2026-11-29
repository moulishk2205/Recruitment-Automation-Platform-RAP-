import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RapLogger } from '@rap/logger';
import { NotificationService } from '@rap/notifications';

/**
 * Durable reminder consumer (RAP §5 worker, business rules 16 & 18).
 *
 * Polls the notification store for due reminders (interview T-10m calls,
 * bi-weekly placement follow-ups) and dispatches them. In production this poll
 * is replaced by a Redis/Temporal-driven queue; the interface is identical.
 */
@Injectable()
export class ReminderConsumer implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private readonly intervalMs = 30_000;

  constructor(
    private readonly notifications: NotificationService,
    private readonly logger: RapLogger,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.logger.log(`Reminder consumer polling every ${this.intervalMs / 1000}s.`, 'ReminderConsumer');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Exposed for tests / manual triggering. */
  async tick(): Promise<number> {
    try {
      const dispatched = await this.notifications.processDueReminders();
      if (dispatched > 0) {
        this.logger.log(`Dispatched ${dispatched} due reminder(s).`, 'ReminderConsumer');
      }
      return dispatched;
    } catch (error) {
      this.logger.error(
        'Reminder poll failed',
        error instanceof Error ? error.stack : undefined,
        'ReminderConsumer',
      );
      return 0;
    }
  }
}
