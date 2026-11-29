import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult, Priority, StateMachine } from '@rap/shared';

export enum TicketStatus {
  OPEN = 'OPEN',
  ASSIGNED = 'ASSIGNED',
  ESCALATED = 'ESCALATED',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

export interface TicketComment {
  id: string;
  authorId: string | null;
  text: string;
  /** Internal notes are not shown to the requester. */
  internal: boolean;
  createdAt: string;
}

export interface Ticket {
  id: string;
  reference: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: Priority;
  requesterId: string | null;
  assigneeId: string | null;
  resolution: string | null;
  comments: TicketComment[];
  createdAt: string;
  updatedAt: string;
}

export const ticketStateMachine = new StateMachine<TicketStatus>('Ticket', {
  [TicketStatus.OPEN]: [TicketStatus.ASSIGNED, TicketStatus.ESCALATED, TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.ASSIGNED]: [TicketStatus.ESCALATED, TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.ESCALATED]: [TicketStatus.ASSIGNED, TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.RESOLVED]: [TicketStatus.CLOSED, TicketStatus.OPEN],
  [TicketStatus.CLOSED]: [],
});

export interface FindTicketsOptions {
  page: number;
  pageSize: number;
  status?: string;
  priority?: string;
  assigneeId?: string;
  search?: string;
}

export interface TicketRepository {
  create(ticket: Ticket): Promise<Ticket>;
  findById(id: string): Promise<Ticket | null>;
  update(id: string, patch: Partial<Ticket>): Promise<Ticket | null>;
  list(options: FindTicketsOptions): Promise<PaginatedResult<Ticket>>;
}

export const TICKET_REPOSITORY = Symbol('TICKET_REPOSITORY');

@Injectable()
export class InMemoryTicketRepository implements TicketRepository {
  private readonly store = new InMemoryStore<Ticket>();

  async create(ticket: Ticket): Promise<Ticket> {
    return this.store.create(ticket);
  }
  async findById(id: string): Promise<Ticket | null> {
    return this.store.findById(id) ?? null;
  }
  async update(id: string, patch: Partial<Ticket>): Promise<Ticket | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async list(options: FindTicketsOptions): Promise<PaginatedResult<Ticket>> {
    const search = options.search?.toLowerCase();
    const predicate = (t: Ticket): boolean => {
      if (options.status && t.status !== options.status) return false;
      if (options.priority && t.priority !== options.priority) return false;
      if (options.assigneeId && t.assigneeId !== options.assigneeId) return false;
      if (search && !`${t.subject} ${t.reference} ${t.description}`.toLowerCase().includes(search)) return false;
      return true;
    };
    const compare = (a: Ticket, b: Ticket): number =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
