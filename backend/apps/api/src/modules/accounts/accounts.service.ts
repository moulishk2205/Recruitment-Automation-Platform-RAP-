import { Inject, Injectable } from '@nestjs/common';
import {
  ACCOUNT_REPOSITORY,
  Account,
  AccountContact,
  AccountRepository,
  RequirementService,
} from '@rap/employer';
import { SubmissionService } from '@rap/recruiter';
import { AuthenticatedActor, generateId, PaginatedResult, ResourceNotFoundException } from '@rap/shared';
import { CreateAccountDto, CreateContactDto, ListAccountsQueryDto, UpdateAccountDto } from './accounts.dto';

export interface AccountMetrics {
  accountId: string;
  openRequirements: number;
  totalSubmissions: number;
  placements: number;
  fillRate: number;
  avgTimeToFillDays: number | null;
  revenueToDate: number | null;
  currency: string;
}

const ACTIVE_REQUIREMENT = ['OPEN', 'ASSIGNED', 'ACCEPTED', 'SOURCING', 'SHORTLISTED'];

/**
 * Client account management (gap analysis §5.5). App-level so it can compose
 * both Requirement (employer) and Submission (recruiter) read models without a
 * services-layer dependency cycle. Requirements/submissions are linked to an
 * account by `clientName` in this in-memory tier.
 */
@Injectable()
export class AccountsService {
  constructor(
    @Inject(ACCOUNT_REPOSITORY) private readonly repo: AccountRepository,
    private readonly requirements: RequirementService,
    private readonly submissions: SubmissionService,
  ) {}

  list(query: ListAccountsQueryDto): Promise<PaginatedResult<Account>> {
    return this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      ownerId: query.ownerId,
    });
  }

  async getById(id: string): Promise<Account> {
    const account = await this.repo.findById(id);
    if (!account) throw new ResourceNotFoundException('Account', id);
    return account;
  }

  create(dto: CreateAccountDto): Promise<Account> {
    return this.repo.create({
      id: generateId(),
      name: dto.name,
      industry: dto.industry ?? null,
      status: dto.status ?? 'PROSPECT',
      ownerId: dto.ownerId ?? null,
      ownerName: dto.ownerName ?? null,
      contractStartDate: dto.contractStartDate ?? null,
      contractEndDate: dto.contractEndDate ?? null,
      slaPolicyId: dto.slaPolicyId ?? null,
      createdAt: new Date().toISOString(),
    });
  }

  async update(id: string, dto: UpdateAccountDto): Promise<Account> {
    await this.getById(id);
    const updated = await this.repo.update(id, dto);
    if (!updated) throw new ResourceNotFoundException('Account', id);
    return updated;
  }

  async requirementsFor(id: string): Promise<unknown[]> {
    const account = await this.getById(id);
    const result = await this.requirements.list({ page: 1, pageSize: 500, search: account.name });
    return result.items.filter((r) => (r as { clientName: string }).clientName === account.name);
  }

  async submissionsFor(id: string): Promise<unknown[]> {
    const account = await this.getById(id);
    const result = await this.submissions.list({ page: 1, pageSize: 1000 } as never);
    return result.items.filter((s) => (s as { clientName: string }).clientName === account.name);
  }

  async metrics(id: string): Promise<AccountMetrics> {
    const account = await this.getById(id);
    const result = await this.requirements.list({ page: 1, pageSize: 500, search: account.name });
    const reqs = result.items.filter(
      (r) => (r as { clientName: string }).clientName === account.name,
    ) as Array<{ domainStatus: string; submittedCount: number }>;

    const openRequirements = reqs.filter((r) => ACTIVE_REQUIREMENT.includes(r.domainStatus)).length;
    const totalSubmissions = reqs.reduce((sum, r) => sum + (r.submittedCount ?? 0), 0);
    const placements = reqs.filter((r) => r.domainStatus === 'CLOSED').length;
    const fillRate = totalSubmissions > 0 ? Math.round((placements / totalSubmissions) * 100) : 0;

    return {
      accountId: id,
      openRequirements,
      totalSubmissions,
      placements,
      fillRate,
      avgTimeToFillDays: null,
      revenueToDate: null,
      currency: 'USD',
    };
  }

  listContacts(id: string): Promise<AccountContact[]> {
    return this.repo.listContacts(id);
  }

  async addContact(id: string, dto: CreateContactDto, _actor?: AuthenticatedActor): Promise<AccountContact> {
    await this.getById(id);
    return this.repo.addContact({
      id: generateId(),
      accountId: id,
      name: dto.name,
      title: dto.title ?? null,
      email: dto.email,
      phone: dto.phone ?? null,
      createdAt: new Date().toISOString(),
    });
  }
}
