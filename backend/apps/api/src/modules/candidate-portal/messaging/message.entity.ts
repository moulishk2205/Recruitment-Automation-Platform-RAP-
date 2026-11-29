import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

/** A message in the candidate ↔ recruiter thread (BRD Candidate portal). */
export interface Message {
  id: string;
  candidateId: string;
  fromUserId: string | null;
  fromRole: 'CANDIDATE' | 'RECRUITER';
  body: string;
  readByCounterparty: boolean;
  createdAt: string;
}

export interface MessageRepository {
  create(message: Message): Promise<Message>;
  threadFor(candidateId: string): Promise<Message[]>;
  markThreadRead(candidateId: string, reader: 'CANDIDATE' | 'RECRUITER'): Promise<void>;
}

export const MESSAGE_REPOSITORY = Symbol('MESSAGE_REPOSITORY');

@Injectable()
export class InMemoryMessageRepository implements MessageRepository {
  private readonly store = new InMemoryStore<Message>();

  async create(message: Message): Promise<Message> {
    return this.store.create(message);
  }

  async threadFor(candidateId: string): Promise<Message[]> {
    return this.store
      .filter((m) => m.candidateId === candidateId)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  }

  async markThreadRead(candidateId: string, reader: 'CANDIDATE' | 'RECRUITER'): Promise<void> {
    // A reader marks messages from the OTHER party as read.
    const from = reader === 'CANDIDATE' ? 'RECRUITER' : 'CANDIDATE';
    for (const m of this.store.filter((x) => x.candidateId === candidateId && x.fromRole === from && !x.readByCounterparty)) {
      this.store.update(m.id, { readByCounterparty: true });
    }
  }
}
