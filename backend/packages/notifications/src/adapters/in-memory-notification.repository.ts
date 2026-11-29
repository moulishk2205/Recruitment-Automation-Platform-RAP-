import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';
import {
  DeliveryRecord,
  Notification,
  NotificationPreference,
  ScheduledReminder,
} from '../domain/notification.entity';
import { NotificationRepository } from '../domain/notification.repository';

@Injectable()
export class InMemoryNotificationRepository implements NotificationRepository {
  private readonly notifications = new InMemoryStore<Notification>();
  private readonly preferences = new Map<string, NotificationPreference>();
  private readonly deliveries = new InMemoryStore<DeliveryRecord>();
  private readonly reminders = new InMemoryStore<ScheduledReminder>();

  async create(notification: Notification): Promise<Notification> {
    return this.notifications.create(notification);
  }

  async listForUser(userId: string, page: number, pageSize: number, unreadOnly: boolean): Promise<PaginatedResult<Notification>> {
    const compare = (a: Notification, b: Notification): number =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    return this.notifications.paginate(
      (n) => n.userId === userId && (!unreadOnly || !n.read),
      page,
      pageSize,
      compare,
    );
  }

  async markRead(id: string, userId: string): Promise<Notification | null> {
    const existing = this.notifications.findById(id);
    if (!existing || existing.userId !== userId) return null;
    return this.notifications.update(id, { read: true }) ?? null;
  }

  async markAllRead(userId: string): Promise<number> {
    let count = 0;
    for (const n of this.notifications.filter((x) => x.userId === userId && !x.read)) {
      this.notifications.update(n.id, { read: true });
      count += 1;
    }
    return count;
  }

  async getPreference(userId: string): Promise<NotificationPreference | null> {
    return this.preferences.get(userId) ?? null;
  }

  async savePreference(pref: NotificationPreference): Promise<NotificationPreference> {
    this.preferences.set(pref.userId, pref);
    return pref;
  }

  async appendDelivery(record: DeliveryRecord): Promise<void> {
    this.deliveries.create(record);
  }

  async listDeliveries(page: number, pageSize: number): Promise<PaginatedResult<DeliveryRecord>> {
    const compare = (a: DeliveryRecord, b: DeliveryRecord): number =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    return this.deliveries.paginate(() => true, page, pageSize, compare);
  }

  async saveReminder(reminder: ScheduledReminder): Promise<ScheduledReminder> {
    return this.reminders.create(reminder);
  }

  async dueReminders(nowIso: string): Promise<ScheduledReminder[]> {
    return this.reminders.filter((r) => !r.delivered && r.dueAt <= nowIso);
  }

  async markReminderDelivered(id: string): Promise<void> {
    this.reminders.update(id, { delivered: true });
  }
}
