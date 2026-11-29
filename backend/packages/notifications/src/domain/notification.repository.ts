import { PaginatedResult } from '@rap/shared';
import {
  DeliveryRecord,
  Notification,
  NotificationPreference,
  ScheduledReminder,
} from './notification.entity';

export interface NotificationRepository {
  create(notification: Notification): Promise<Notification>;
  listForUser(userId: string, page: number, pageSize: number, unreadOnly: boolean): Promise<PaginatedResult<Notification>>;
  markRead(id: string, userId: string): Promise<Notification | null>;
  markAllRead(userId: string): Promise<number>;
  getPreference(userId: string): Promise<NotificationPreference | null>;
  savePreference(pref: NotificationPreference): Promise<NotificationPreference>;
  appendDelivery(record: DeliveryRecord): Promise<void>;
  listDeliveries(page: number, pageSize: number): Promise<PaginatedResult<DeliveryRecord>>;
  // Scheduled reminders (business rules 16 & 18)
  saveReminder(reminder: ScheduledReminder): Promise<ScheduledReminder>;
  dueReminders(nowIso: string): Promise<ScheduledReminder[]>;
  markReminderDelivered(id: string): Promise<void>;
}

export const NOTIFICATION_REPOSITORY = Symbol('NOTIFICATION_REPOSITORY');
