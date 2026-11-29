import { Inject, Injectable } from '@nestjs/common';
import {
  AuthenticatedActor,
  generateId,
  PaginatedResult,
  Priority,
  reference as makeReference,
  ResourceNotFoundException,
} from '@rap/shared';
import {
  FindTicketsOptions,
  Ticket,
  ticketStateMachine,
  TICKET_REPOSITORY,
  TicketRepository,
  TicketStatus,
} from './domain/ticket.entity';

/** Support ticket application service (RAP §5, BRD Support portal). */
@Injectable()
export class SupportService {
  constructor(@Inject(TICKET_REPOSITORY) private readonly repo: TicketRepository) {}

  create(
    input: { subject: string; description: string; priority?: Priority },
    actor?: AuthenticatedActor,
  ): Promise<Ticket> {
    const now = new Date().toISOString();
    return this.repo.create({
      id: generateId(),
      reference: makeReference('TKT', new Date().getUTCFullYear(), Math.floor(Date.now() % 10000)),
      subject: input.subject,
      description: input.description,
      status: TicketStatus.OPEN,
      priority: input.priority ?? Priority.MEDIUM,
      requesterId: actor?.id ?? null,
      assigneeId: null,
      resolution: null,
      comments: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(
    id: string,
    patch: { subject?: string; description?: string; priority?: Priority },
  ): Promise<Ticket> {
    await this.getOrThrow(id);
    return (await this.repo.update(id, patch))!;
  }

  async reopen(id: string): Promise<Ticket> {
    const ticket = await this.getOrThrow(id);
    ticketStateMachine.assert(ticket.status, TicketStatus.OPEN);
    return (await this.repo.update(id, { status: TicketStatus.OPEN, resolution: null }))!;
  }

  list(options: FindTicketsOptions): Promise<PaginatedResult<Ticket>> {
    return this.repo.list(options);
  }

  async getById(id: string): Promise<Ticket> {
    return this.getOrThrow(id);
  }

  async assign(id: string, assigneeId: string): Promise<Ticket> {
    const ticket = await this.getOrThrow(id);
    ticketStateMachine.assert(ticket.status, TicketStatus.ASSIGNED);
    return (await this.repo.update(id, { status: TicketStatus.ASSIGNED, assigneeId }))!;
  }

  async escalate(id: string): Promise<Ticket> {
    const ticket = await this.getOrThrow(id);
    ticketStateMachine.assert(ticket.status, TicketStatus.ESCALATED);
    return (await this.repo.update(id, { status: TicketStatus.ESCALATED }))!;
  }

  async resolve(id: string, resolution?: string): Promise<Ticket> {
    const ticket = await this.getOrThrow(id);
    ticketStateMachine.assert(ticket.status, TicketStatus.RESOLVED);
    return (await this.repo.update(id, { status: TicketStatus.RESOLVED, resolution: resolution ?? null }))!;
  }

  async addComment(
    id: string,
    text: string,
    internal = false,
    actor?: AuthenticatedActor,
  ): Promise<Ticket> {
    const ticket = await this.getOrThrow(id);
    const comment = {
      id: generateId(),
      authorId: actor?.id ?? null,
      text,
      internal,
      createdAt: new Date().toISOString(),
    };
    return (await this.repo.update(id, { comments: [...ticket.comments, comment] }))!;
  }

  /** Support portal metrics (gap analysis §5.6). */
  async metrics(): Promise<{
    total: number;
    open: number;
    assigned: number;
    escalated: number;
    resolved: number;
    byPriority: Record<string, number>;
  }> {
    const all = await this.repo.list({ page: 1, pageSize: 1000 });
    const byPriority: Record<string, number> = {};
    let open = 0;
    let assigned = 0;
    let escalated = 0;
    let resolved = 0;
    for (const t of all.items) {
      byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
      if (t.status === TicketStatus.OPEN) open += 1;
      else if (t.status === TicketStatus.ASSIGNED) assigned += 1;
      else if (t.status === TicketStatus.ESCALATED) escalated += 1;
      else if (t.status === TicketStatus.RESOLVED || t.status === TicketStatus.CLOSED) resolved += 1;
    }
    return { total: all.total, open, assigned, escalated, resolved, byPriority };
  }

  private async getOrThrow(id: string): Promise<Ticket> {
    const ticket = await this.repo.findById(id);
    if (!ticket) throw new ResourceNotFoundException('Ticket', id);
    return ticket;
  }
}
