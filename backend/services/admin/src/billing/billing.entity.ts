import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult, StateMachine } from '@rap/shared';

export enum InvoiceStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
  PAID = 'PAID',
  OVERDUE = 'OVERDUE',
  VOID = 'VOID',
}

export enum SubscriptionStatus {
  TRIALING = 'TRIALING',
  ACTIVE = 'ACTIVE',
  PAST_DUE = 'PAST_DUE',
  CANCELLED = 'CANCELLED',
}

export enum BillingPlan {
  STARTER = 'STARTER',
  GROWTH = 'GROWTH',
  ENTERPRISE = 'ENTERPRISE',
}

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
}

/** Invoice (BRD Super Admin/Employer — invoicing & billing history). */
export interface Invoice {
  id: string;
  number: string;
  organizationId: string;
  subscriptionId: string | null;
  placementId: string | null;
  status: InvoiceStatus;
  currency: string;
  amount: number;
  lineItems: InvoiceLineItem[];
  issueDate: string;
  dueDate: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Subscription {
  id: string;
  organizationId: string;
  plan: BillingPlan;
  status: SubscriptionStatus;
  seats: number;
  pricePerSeat: number;
  currency: string;
  renewsAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Legal invoice transitions. */
export const invoiceStateMachine = new StateMachine<InvoiceStatus>('Invoice', {
  [InvoiceStatus.DRAFT]: [InvoiceStatus.SENT, InvoiceStatus.VOID],
  [InvoiceStatus.SENT]: [InvoiceStatus.PAID, InvoiceStatus.OVERDUE, InvoiceStatus.VOID],
  [InvoiceStatus.OVERDUE]: [InvoiceStatus.PAID, InvoiceStatus.VOID],
  [InvoiceStatus.PAID]: [],
  [InvoiceStatus.VOID]: [],
});

export interface FindInvoicesOptions {
  page: number;
  pageSize: number;
  organizationId?: string;
  status?: string;
}

export interface BillingRepository {
  createInvoice(invoice: Invoice): Promise<Invoice>;
  findInvoice(id: string): Promise<Invoice | null>;
  updateInvoice(id: string, patch: Partial<Invoice>): Promise<Invoice | null>;
  listInvoices(options: FindInvoicesOptions): Promise<PaginatedResult<Invoice>>;
  listSubscriptions(organizationId?: string): Promise<Subscription[]>;
  upsertSubscription(sub: Subscription): Promise<Subscription>;
}

export const BILLING_REPOSITORY = Symbol('BILLING_REPOSITORY');

@Injectable()
export class InMemoryBillingRepository implements BillingRepository {
  private readonly invoices = new InMemoryStore<Invoice>();
  private readonly subscriptions = new InMemoryStore<Subscription>();

  async createInvoice(invoice: Invoice): Promise<Invoice> {
    return this.invoices.create(invoice);
  }
  async findInvoice(id: string): Promise<Invoice | null> {
    return this.invoices.findById(id) ?? null;
  }
  async updateInvoice(id: string, patch: Partial<Invoice>): Promise<Invoice | null> {
    return this.invoices.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async listInvoices(options: FindInvoicesOptions): Promise<PaginatedResult<Invoice>> {
    const predicate = (i: Invoice): boolean => {
      if (options.organizationId && i.organizationId !== options.organizationId) return false;
      if (options.status && i.status !== options.status) return false;
      return true;
    };
    const compare = (a: Invoice, b: Invoice): number =>
      a.issueDate < b.issueDate ? 1 : a.issueDate > b.issueDate ? -1 : 0;
    return this.invoices.paginate(predicate, options.page, options.pageSize, compare);
  }
  async listSubscriptions(organizationId?: string): Promise<Subscription[]> {
    return this.subscriptions.filter((s) => !organizationId || s.organizationId === organizationId);
  }
  async upsertSubscription(sub: Subscription): Promise<Subscription> {
    const existing = this.subscriptions.findOne((s) => s.organizationId === sub.organizationId);
    if (existing) return this.subscriptions.update(existing.id, { ...sub, id: existing.id })!;
    return this.subscriptions.create(sub);
  }
}
