import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult, Role } from '@rap/shared';
import { User, UserStatus } from '../domain/user.entity';
import { FindUsersOptions, UserRepository } from '../domain/user.repository';

/** bcrypt hash of the bootstrap password `Passw0rd!23` (same as RAP_DB `prisma/seed.ts`). */
const BOOTSTRAP_HASH = '$2a$12$v1P6t4SNlrtkAj5fTTtW1OWUnoYlYnH4U3.GQOQ5MIl4EvukG74Uy';
const T = '2026-01-01T00:00:00.000Z';

function bootstrapUser(partial: Partial<User> & Pick<User, 'id' | 'email' | 'firstName' | 'lastName' | 'roles'>): User {
  return {
    passwordHash: BOOTSTRAP_HASH,
    permissions: undefined,
    status: UserStatus.ACTIVE,
    organizationId: null,
    jobTitle: null,
    avatarUrl: null,
    phone: null,
    mfaEnabled: false,
    lastLoginAt: null,
    createdAt: T,
    updatedAt: T,
    ...partial,
  };
}

/**
 * Bootstrap login accounts — one per internal role, so memory mode can be signed
 * into. They are not business data; nothing else is preloaded in memory mode.
 * Ids, roles and password match the RAP_DB seed.
 */
const BOOTSTRAP_USERS: User[] = [
  bootstrapUser({ id: 'usr-super', email: 'super.admin@spairotech.com', firstName: 'Sana', lastName: 'Super', roles: [Role.SUPER_ADMIN], jobTitle: 'Platform Owner' }),
  bootstrapUser({ id: 'usr-admin', email: 'admin@spairotech.com', firstName: 'Aria', lastName: 'Admin', roles: [Role.ADMIN], jobTitle: 'Administrator' }),
  bootstrapUser({ id: 'usr-recruiter', email: 'recruiter@spairotech.com', firstName: 'Riya', lastName: 'Recruiter', roles: [Role.RECRUITER], jobTitle: 'Senior Recruiter' }),
  bootstrapUser({ id: 'usr-rm', email: 'rm@spairotech.com', firstName: 'Ravi', lastName: 'Manager', roles: [Role.RESOURCE_MANAGER], jobTitle: 'Resource Manager' }),
  bootstrapUser({ id: 'usr-am', email: 'am@spairotech.com', firstName: 'Alex', lastName: 'Account', roles: [Role.ACCOUNT_MANAGER], jobTitle: 'Account Manager' }),
  bootstrapUser({ id: 'usr-support', email: 'support@spairotech.com', firstName: 'Sam', lastName: 'Support', roles: [Role.SUPPORT], jobTitle: 'Support Specialist' }),
  bootstrapUser({ id: 'usr-auditor', email: 'auditor@spairotech.com', firstName: 'Ada', lastName: 'Auditor', roles: [Role.AUDITOR], jobTitle: 'Compliance Auditor' }),
];

@Injectable()
export class InMemoryUserRepository implements UserRepository {
  private readonly store = new InMemoryStore<User>(BOOTSTRAP_USERS);

  async create(user: User): Promise<User> {
    return this.store.create(user);
  }

  async findById(id: string): Promise<User | null> {
    return this.store.findById(id) ?? null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    return this.store.findOne((u) => u.email.toLowerCase() === normalized) ?? null;
  }

  async update(id: string, patch: Partial<User>): Promise<User | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }

  async existsByEmail(email: string): Promise<boolean> {
    return (await this.findByEmail(email)) !== null;
  }

  async list(options: FindUsersOptions): Promise<PaginatedResult<User>> {
    const search = options.search?.toLowerCase();
    const predicate = (u: User): boolean => {
      if (options.role && !u.roles.includes(options.role as Role)) return false;
      if (options.status && u.status !== options.status) return false;
      if (search) {
        const haystack = `${u.firstName} ${u.lastName} ${u.email} ${u.jobTitle ?? ''}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    };
    const dir = options.sortOrder === 'asc' ? 1 : -1;
    const key = options.sortBy ?? 'createdAt';
    const compare = (a: User, b: User): number => {
      const av = String((a as unknown as Record<string, unknown>)[key] ?? '');
      const bv = String((b as unknown as Record<string, unknown>)[key] ?? '');
      return av < bv ? -dir : av > bv ? dir : 0;
    };
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
