import { PaginatedResult } from '@rap/shared';
import { User } from './user.entity';

export interface FindUsersOptions {
  page: number;
  pageSize: number;
  search?: string;
  role?: string;
  status?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/**
 * Persistence boundary for users (RAP §9). Application services depend on this
 * interface + token — never on Prisma directly. The database repository plugs a
 * Prisma adapter in behind it; a dev in-memory adapter satisfies it today.
 */
export interface UserRepository {
  create(user: User): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  update(id: string, patch: Partial<User>): Promise<User | null>;
  list(options: FindUsersOptions): Promise<PaginatedResult<User>>;
  existsByEmail(email: string): Promise<boolean>;
}

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');
