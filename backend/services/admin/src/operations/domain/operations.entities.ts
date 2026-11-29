import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

/* ------------------------------------------------------------------ */
/* SLA policies + breaches + escalations (gap analysis §5.3).          */
/* Entities + repository ports + in-memory dev adapters, co-located    */
/* per the existing convention (see ticket.entity.ts).                 */
/* ------------------------------------------------------------------ */

export type SlaSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type SlaEntityType = 'REQUIREMENT' | 'SUBMISSION' | 'INTERVIEW' | 'TICKET';
export type SlaBreachStatus = 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'RESOLVED';
export type EscalationStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface SlaPolicy {
  id: string;
  name: string;
  entityType: SlaEntityType;
  fromStatus: string;
  toStatus: string;
  targetHours: number;
  warnAtPercent: number;
  severity: SlaSeverity;
  active: boolean;
  createdAt: string;
}

export interface SlaBreach {
  id: string;
  policyId: string;
  policyName: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  ownerId: string | null;
  ownerName: string | null;
  dueAt: string;
  breachedAt: string | null;
  status: SlaBreachStatus;
  elapsedHours: number;
  targetHours: number;
}

export interface Escalation {
  id: string;
  reason: string;
  entityType: string;
  entityId: string;
  raisedBy: string;
  raisedAt: string;
  assignedTo: string | null;
  severity: SlaSeverity;
  status: EscalationStatus;
  resolvedAt: string | null;
  resolution: string | null;
}

export interface SlaPolicyRepository {
  create(p: SlaPolicy): Promise<SlaPolicy>;
  findById(id: string): Promise<SlaPolicy | null>;
  update(id: string, patch: Partial<SlaPolicy>): Promise<SlaPolicy | null>;
  list(): Promise<SlaPolicy[]>;
}
export interface SlaBreachRepository {
  list(filter: { status?: string; severity?: string; ownerId?: string }): Promise<SlaBreach[]>;
}
export interface EscalationRepository {
  create(e: Escalation): Promise<Escalation>;
  findById(id: string): Promise<Escalation | null>;
  update(id: string, patch: Partial<Escalation>): Promise<Escalation | null>;
  list(filter: { status?: string }): Promise<Escalation[]>;
}

export const SLA_POLICY_REPOSITORY = Symbol('SLA_POLICY_REPOSITORY');
export const SLA_BREACH_REPOSITORY = Symbol('SLA_BREACH_REPOSITORY');
export const ESCALATION_REPOSITORY = Symbol('ESCALATION_REPOSITORY');

@Injectable()
export class InMemorySlaPolicyRepository implements SlaPolicyRepository {
  private readonly store = new InMemoryStore<SlaPolicy>();
  async create(p: SlaPolicy) { return this.store.create(p); }
  async findById(id: string) { return this.store.findById(id) ?? null; }
  async update(id: string, patch: Partial<SlaPolicy>) { return this.store.update(id, patch) ?? null; }
  async list() { return this.store.findAll(); }
}

@Injectable()
export class InMemorySlaBreachRepository implements SlaBreachRepository {
  private readonly store = new InMemoryStore<SlaBreach>();
  async list(filter: { status?: string; severity?: string; ownerId?: string }) {
    return this.store.filter((b) => {
      if (filter.status && b.status !== filter.status) return false;
      if (filter.ownerId && b.ownerId !== filter.ownerId) return false;
      return true;
    });
  }
}

@Injectable()
export class InMemoryEscalationRepository implements EscalationRepository {
  private readonly store = new InMemoryStore<Escalation>();
  async create(e: Escalation) { return this.store.create(e); }
  async findById(id: string) { return this.store.findById(id) ?? null; }
  async update(id: string, patch: Partial<Escalation>) { return this.store.update(id, patch) ?? null; }
  async list(filter: { status?: string }) {
    return this.store.filter((e) => !filter.status || e.status === filter.status);
  }
}
