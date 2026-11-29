import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';

export type AccountStatus = 'PROSPECT' | 'ACTIVE' | 'DORMANT' | 'CHURNED';

/**
 * Client account (gap analysis §5.5). Normalises the free-text `clientName`
 * that lives on Requirement today. `clientName` is kept as a denormalised
 * display field so the existing frontend keeps working; requirements are linked
 * to accounts by name in this in-memory tier (the DB team adds the FK).
 */
export interface Account {
  id: string;
  name: string;
  industry: string | null;
  status: AccountStatus;
  ownerId: string | null;
  ownerName: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  slaPolicyId: string | null;
  createdAt: string;
}

export interface AccountContact {
  id: string;
  accountId: string;
  name: string;
  title: string | null;
  email: string;
  phone: string | null;
  createdAt: string;
}

export interface FindAccountsOptions {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
  ownerId?: string;
}

export interface AccountRepository {
  create(a: Account): Promise<Account>;
  findById(id: string): Promise<Account | null>;
  update(id: string, patch: Partial<Account>): Promise<Account | null>;
  list(options: FindAccountsOptions): Promise<PaginatedResult<Account>>;
  addContact(c: AccountContact): Promise<AccountContact>;
  listContacts(accountId: string): Promise<AccountContact[]>;
}

export const ACCOUNT_REPOSITORY = Symbol('ACCOUNT_REPOSITORY');

@Injectable()
export class InMemoryAccountRepository implements AccountRepository {
  private readonly accounts = new InMemoryStore<Account>();
  private readonly contacts = new InMemoryStore<AccountContact>();

  async create(a: Account) { return this.accounts.create(a); }
  async findById(id: string) { return this.accounts.findById(id) ?? null; }
  async update(id: string, patch: Partial<Account>) { return this.accounts.update(id, patch) ?? null; }

  async list(options: FindAccountsOptions): Promise<PaginatedResult<Account>> {
    const search = options.search?.toLowerCase();
    const predicate = (a: Account): boolean => {
      if (options.status && a.status !== options.status) return false;
      if (options.ownerId && a.ownerId !== options.ownerId) return false;
      if (search && !`${a.name} ${a.industry ?? ''}`.toLowerCase().includes(search)) return false;
      return true;
    };
    const compare = (a: Account, b: Account): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    return this.accounts.paginate(predicate, options.page, options.pageSize, compare);
  }

  async addContact(c: AccountContact) { return this.contacts.create(c); }
  async listContacts(accountId: string) { return this.contacts.filter((c) => c.accountId === accountId); }
}
