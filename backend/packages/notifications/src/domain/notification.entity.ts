import { NotificationChannel, NotificationDeliveryStatus, NotificationType } from '@rap/shared';

/** In-app notification record. */
export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  data: Record<string, unknown> | null;
  createdAt: string;
}

/** Per-user channel preferences (RAP business rule 13: respect consent/prefs). */
export interface NotificationPreference {
  userId: string;
  inApp: boolean;
  email: boolean;
  sms: boolean;
}

/** Provider-neutral delivery attempt record (retry/idempotency metadata). */
export interface DeliveryRecord {
  id: string;
  notificationId: string;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  /** Idempotency key so re-processing a queued event doesn't double-send. */
  idempotencyKey: string;
  attempts: number;
  providerMessageId: string | null;
  createdAt: string;
}

/**
 * A notification scheduled for future delivery (RAP business rules 16 & 18:
 * interview T-10m reminders and bi-weekly placement follow-ups). apps/worker
 * polls due, undelivered reminders and dispatches them through NotificationService.
 */
export interface ScheduledReminder {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, unknown> | null;
  /** ISO time the reminder becomes due. */
  dueAt: string;
  delivered: boolean;
  createdAt: string;
}

/** Domain event that requests a notification (provider-neutral payload). */
export interface NotificationEvent {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  channels?: NotificationChannel[];
  data?: Record<string, unknown>;
  /** Optional target contact overrides (else resolved from the user record). */
  email?: string;
  phone?: string;
  idempotencyKey?: string;
}
