import { Inject, Injectable } from '@nestjs/common';
import { NotificationService } from '@rap/notifications';
import { generateId, NotificationType } from '@rap/shared';
import { MESSAGE_REPOSITORY, Message, MessageRepository } from './message.entity';

/**
 * Candidate ↔ recruiter messaging (BRD Candidate portal). A simple thread keyed
 * by candidate. Sending a message emits a notification to the counterparty.
 */
@Injectable()
export class MessageService {
  constructor(
    @Inject(MESSAGE_REPOSITORY) private readonly repo: MessageRepository,
    private readonly notifications: NotificationService,
  ) {}

  async thread(candidateId: string, reader: 'CANDIDATE' | 'RECRUITER'): Promise<Message[]> {
    await this.repo.markThreadRead(candidateId, reader);
    return this.repo.threadFor(candidateId);
  }

  async send(
    candidateId: string,
    fromRole: 'CANDIDATE' | 'RECRUITER',
    fromUserId: string | null,
    body: string,
    notifyUserId?: string | null,
  ): Promise<Message> {
    const message = await this.repo.create({
      id: generateId(),
      candidateId,
      fromUserId,
      fromRole,
      body,
      readByCounterparty: false,
      createdAt: new Date().toISOString(),
    });
    if (notifyUserId) {
      await this.notifications
        .notify({
          userId: notifyUserId,
          type: NotificationType.GENERIC,
          title: fromRole === 'CANDIDATE' ? 'New message from a candidate' : 'New message from your recruiter',
          message: body.slice(0, 140),
          data: { candidateId },
        })
        .catch(() => undefined);
    }
    return message;
  }
}
