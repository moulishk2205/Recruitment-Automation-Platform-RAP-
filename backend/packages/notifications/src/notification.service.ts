import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_PROVIDER,
  EmailProvider,
  SMS_PROVIDER,
  SmsProvider,
} from '@rap/integrations';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  generateId,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationType,
  PaginatedResult,
} from '@rap/shared';
import { RapLogger } from '@rap/logger';
import {
  DeliveryRecord,
  Notification,
  NotificationEvent,
  NotificationPreference,
  ScheduledReminder,
} from './domain/notification.entity';
import {
  NOTIFICATION_REPOSITORY,
  NotificationRepository,
} from './domain/notification.repository';

const DEFAULT_PREFERENCE = (userId: string): NotificationPreference => ({
  userId,
  inApp: true,
  email: true,
  sms: false,
});

/**
 * Notification orchestration (RAP §5I). Provider-neutral: it composes the
 * in-app store with the email/SMS provider tokens from packages/integrations,
 * honours per-user preferences (business rule 13), records idempotent delivery
 * attempts, and audits every dispatch. Hard-coded Twilio/SendGrid logic never
 * appears here.
 */
@Injectable()
export class NotificationService {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly repo: NotificationRepository,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly logger: RapLogger,
  ) {}

  async notify(event: NotificationEvent): Promise<Notification | null> {
    const pref = (await this.repo.getPreference(event.userId)) ?? DEFAULT_PREFERENCE(event.userId);
    const channels = event.channels ?? [NotificationChannel.IN_APP, NotificationChannel.EMAIL];
    const idempotencyKey = event.idempotencyKey ?? generateId();

    let created: Notification | null = null;
    if (channels.includes(NotificationChannel.IN_APP) && pref.inApp) {
      created = await this.repo.create({
        id: generateId(),
        userId: event.userId,
        type: event.type,
        title: event.title,
        message: event.message,
        read: false,
        data: event.data ?? null,
        createdAt: new Date().toISOString(),
      });
    }

    if (channels.includes(NotificationChannel.EMAIL)) {
      await this.dispatch(NotificationChannel.EMAIL, pref.email && !!event.email, idempotencyKey, async () => {
        const res = await this.email.send({ to: event.email!, subject: event.title, body: event.message });
        return res.id;
      });
    }
    if (channels.includes(NotificationChannel.SMS)) {
      await this.dispatch(NotificationChannel.SMS, pref.sms && !!event.phone, idempotencyKey, async () => {
        const res = await this.sms.send({ to: event.phone!, body: event.message });
        return res.id;
      });
    }

    await this.audit.record({
      action: AuditAction.NOTIFICATION_DISPATCH_REQUESTED,
      actorId: null,
      targetType: 'User',
      targetId: event.userId,
      metadata: { type: event.type, channels },
    });
    return created;
  }

  listForUser(userId: string, page: number, pageSize: number, unreadOnly: boolean): Promise<PaginatedResult<Notification>> {
    return this.repo.listForUser(userId, page, pageSize, unreadOnly);
  }

  markRead(id: string, userId: string): Promise<Notification | null> {
    return this.repo.markRead(id, userId);
  }

  markAllRead(userId: string): Promise<{ updated: number }> {
    return this.repo.markAllRead(userId).then((updated) => ({ updated }));
  }

  async getPreferences(userId: string): Promise<NotificationPreference> {
    return (await this.repo.getPreference(userId)) ?? DEFAULT_PREFERENCE(userId);
  }

  savePreferences(pref: NotificationPreference): Promise<NotificationPreference> {
    return this.repo.savePreference(pref);
  }

  listDeliveries(page: number, pageSize: number): Promise<PaginatedResult<DeliveryRecord>> {
    return this.repo.listDeliveries(page, pageSize);
  }

  /**
   * Schedule a future reminder (business rules 16 & 18). apps/worker polls
   * `processDueReminders` and dispatches through `notify`. A past/near `dueAt`
   * simply becomes due on the next poll.
   */
  async scheduleReminder(input: {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    dueAt: string;
    data?: Record<string, unknown>;
  }): Promise<ScheduledReminder> {
    return this.repo.saveReminder({
      id: generateId(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      data: input.data ?? null,
      dueAt: input.dueAt,
      delivered: false,
      createdAt: new Date().toISOString(),
    });
  }

  /**
   * Deliver every due, undelivered reminder. Called on an interval by
   * apps/worker. Returns the number dispatched.
   */
  async processDueReminders(nowMs: number = Date.now()): Promise<number> {
    const due = await this.repo.dueReminders(new Date(nowMs).toISOString());
    let dispatched = 0;
    for (const reminder of due) {
      await this.notify({
        userId: reminder.userId,
        type: reminder.type,
        title: reminder.title,
        message: reminder.message,
        data: reminder.data ?? undefined,
        idempotencyKey: `reminder:${reminder.id}`,
      }).catch(() => undefined);
      await this.repo.markReminderDelivered(reminder.id);
      dispatched += 1;
    }
    return dispatched;
  }

  private async dispatch(
    channel: NotificationChannel,
    allowed: boolean,
    idempotencyKey: string,
    send: () => Promise<string>,
  ): Promise<void> {
    if (!allowed) {
      await this.record(channel, NotificationDeliveryStatus.SUPPRESSED_BY_PREFERENCE, idempotencyKey, null);
      return;
    }
    try {
      const providerMessageId = await send();
      await this.record(channel, NotificationDeliveryStatus.SENT, idempotencyKey, providerMessageId);
    } catch (error) {
      this.logger.error(`Notification ${channel} delivery failed`, undefined, 'NotificationService', { error: String(error) });
      await this.record(channel, NotificationDeliveryStatus.FAILED, idempotencyKey, null);
    }
  }

  private async record(
    channel: NotificationChannel,
    status: NotificationDeliveryStatus,
    idempotencyKey: string,
    providerMessageId: string | null,
  ): Promise<void> {
    await this.repo.appendDelivery({
      id: generateId(),
      notificationId: idempotencyKey,
      channel,
      status,
      idempotencyKey,
      attempts: 1,
      providerMessageId,
      createdAt: new Date().toISOString(),
    });
  }
}
