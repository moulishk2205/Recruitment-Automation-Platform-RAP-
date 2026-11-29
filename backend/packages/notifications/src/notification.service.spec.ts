import { AuditRecorder, NotificationType } from '@rap/shared';
import { InMemoryNotificationRepository } from './adapters/in-memory-notification.repository';
import { NotificationService } from './notification.service';

const email = { send: jest.fn().mockResolvedValue({ id: 'm1' }) };
const sms = { send: jest.fn().mockResolvedValue({ id: 's1' }) };
const logger = { log: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), verbose: jest.fn() };

describe('NotificationService — reminders (rules 16 & 18)', () => {
  let service: NotificationService;

  beforeEach(() => {
    const audit: AuditRecorder = { record: jest.fn().mockResolvedValue(undefined) };
    service = new NotificationService(
      new InMemoryNotificationRepository(),
      email as never,
      sms as never,
      audit,
      logger as never,
    );
    jest.clearAllMocks();
  });

  it('creates an in-app notification on notify()', async () => {
    const n = await service.notify({
      userId: 'usr-recruiter',
      type: NotificationType.GENERIC,
      title: 'Hello',
      message: 'World',
    });
    expect(n).not.toBeNull();
    const list = await service.listForUser('usr-recruiter', 1, 50, false);
    expect(list.items.some((x) => x.title === 'Hello')).toBe(true);
  });

  it('delivers a due reminder exactly once', async () => {
    await service.scheduleReminder({
      userId: 'usr-recruiter',
      type: NotificationType.INTERVIEW_REMINDER,
      title: 'Call candidate',
      message: 'in 10 minutes',
      dueAt: new Date(Date.now() - 60_000).toISOString(), // already due
    });

    const first = await service.processDueReminders(Date.now());
    expect(first).toBe(1);

    // Marked delivered → no longer due.
    const second = await service.processDueReminders(Date.now());
    expect(second).toBe(0);
  });

  it('does NOT deliver a future reminder', async () => {
    await service.scheduleReminder({
      userId: 'usr-recruiter',
      type: NotificationType.PLACEMENT_FOLLOW_UP,
      title: 'Follow up',
      message: 'in 2 weeks',
      dueAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    });
    expect(await service.processDueReminders(Date.now())).toBe(0);
  });
});
