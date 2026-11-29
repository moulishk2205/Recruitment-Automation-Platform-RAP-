import { Inject, Injectable } from '@nestjs/common';
import {
  AuthenticatedActor,
  generateId,
  PaginatedResult,
  reference as makeReference,
  ResourceNotFoundException,
} from '@rap/shared';
import {
  BILLING_REPOSITORY,
  BillingPlan,
  BillingRepository,
  FindInvoicesOptions,
  Invoice,
  invoiceStateMachine,
  InvoiceStatus,
  Subscription,
  SubscriptionStatus,
} from './billing.entity';

export interface CreateInvoiceInput {
  organizationId: string;
  currency?: string;
  lineItems: { description: string; quantity: number; unitAmount: number }[];
  dueInDays?: number;
  subscriptionId?: string;
  placementId?: string;
}

/** Billing & subscription management (BRD Super Admin/Employer). */
@Injectable()
export class BillingService {
  private seq = 0;

  constructor(@Inject(BILLING_REPOSITORY) private readonly repo: BillingRepository) {}

  async createInvoice(input: CreateInvoiceInput, _actor?: AuthenticatedActor): Promise<Invoice> {
    const now = Date.now();
    const lineItems = input.lineItems.map((li) => ({ ...li, amount: li.quantity * li.unitAmount }));
    const amount = lineItems.reduce((sum, li) => sum + li.amount, 0);
    return this.repo.createInvoice({
      id: generateId(),
      number: makeReference('INV', 2026, (this.seq += 1)),
      organizationId: input.organizationId,
      subscriptionId: input.subscriptionId ?? null,
      placementId: input.placementId ?? null,
      status: InvoiceStatus.DRAFT,
      currency: input.currency ?? 'USD',
      amount,
      lineItems,
      issueDate: new Date(now).toISOString(),
      dueDate: new Date(now + (input.dueInDays ?? 15) * 86_400_000).toISOString(),
      paidAt: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
  }

  listInvoices(options: FindInvoicesOptions): Promise<PaginatedResult<Invoice>> {
    return this.repo.listInvoices(options);
  }

  async getInvoice(id: string): Promise<Invoice> {
    const invoice = await this.repo.findInvoice(id);
    if (!invoice) throw new ResourceNotFoundException('Invoice', id);
    return invoice;
  }

  async transitionInvoice(id: string, to: InvoiceStatus): Promise<Invoice> {
    const invoice = await this.getInvoice(id);
    invoiceStateMachine.assert(invoice.status, to);
    const patch: Partial<Invoice> = { status: to };
    if (to === InvoiceStatus.PAID) patch.paidAt = new Date().toISOString();
    return (await this.repo.updateInvoice(id, patch))!;
  }

  listSubscriptions(organizationId?: string): Promise<Subscription[]> {
    return this.repo.listSubscriptions(organizationId);
  }

  async upsertSubscription(input: {
    organizationId: string;
    plan: BillingPlan;
    seats: number;
    pricePerSeat: number;
    currency?: string;
    renewsAt: string;
  }): Promise<Subscription> {
    const now = new Date().toISOString();
    return this.repo.upsertSubscription({
      id: generateId(),
      organizationId: input.organizationId,
      plan: input.plan,
      status: SubscriptionStatus.ACTIVE,
      seats: input.seats,
      pricePerSeat: input.pricePerSeat,
      currency: input.currency ?? 'USD',
      renewsAt: input.renewsAt,
      createdAt: now,
      updatedAt: now,
    });
  }
}
