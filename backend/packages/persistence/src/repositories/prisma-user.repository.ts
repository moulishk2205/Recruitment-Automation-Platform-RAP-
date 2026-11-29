import { Injectable } from '@nestjs/common';
import type { FindUsersOptions, User, UserRepository } from '@rap/admin';
import type { PaginatedResult } from '@rap/shared';
import { definedOnly, likeLiteral, toIso, toIsoOrNull } from '../mappers';
import { PrismaService } from '../prisma.service';

type Row = NonNullable<Awaited<ReturnType<PrismaService['user']['findUnique']>>>;

/**
 * User persistence — the identity behind every authenticated request.
 *
 * `passwordHash` is stored and compared here but must never leave the service
 * layer; the auth module strips it before anything reaches a DTO.
 */
@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  private toDomain(row: Row): User {
    return {
      ...row,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      lastLoginAt: toIsoOrNull(row.lastLoginAt as Date | null),
      deletedAt: toIsoOrNull(row.deletedAt as Date | null),
    } as unknown as User;
  }

  private readonly liveOnly = { deletedAt: null };

  async create(user: User): Promise<User> {
    const row = await this.prisma.user.create({
      data: {
        ...(user as unknown as Record<string, unknown>),
        createdAt: new Date(user.createdAt),
        updatedAt: new Date(user.updatedAt),
      } as never,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.prisma.user.findFirst({ where: { id, ...this.liveOnly } });
    return row ? this.toDomain(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    // Login must not depend on how the user capitalised their address. The value
    // goes through `likeLiteral` so a `_` cannot match someone else's `.`.
    const row = await this.prisma.user.findFirst({
      where: {
        email: { equals: likeLiteral(email.trim()), mode: 'insensitive' },
        ...this.liveOnly,
      },
    });
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, patch: Partial<User>): Promise<User | null> {
    const existing = await this.prisma.user.findFirst({
      where: { id, ...this.liveOnly },
      select: { id: true },
    });
    if (!existing) return null;

    const data = definedOnly({ ...(patch as unknown as Record<string, unknown>) });
    delete (data as Record<string, unknown>).id;
    delete (data as Record<string, unknown>).createdAt;
    delete (data as Record<string, unknown>).updatedAt;

    for (const key of ['lastLoginAt', 'deletedAt']) {
      const value = data[key];
      if (typeof value === 'string') data[key] = new Date(value);
    }

    const row = await this.prisma.user.update({ where: { id }, data: data as never });
    return this.toDomain(row);
  }

  async list(options: FindUsersOptions): Promise<PaginatedResult<User>> {
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize || 20));

    const where: Record<string, unknown> = { ...this.liveOnly };
    const opts = options as unknown as Record<string, unknown>;

    if (opts.status) where.status = opts.status;
    if (opts.role) where.roles = { has: opts.role };
    if (opts.organizationId) where.organizationId = opts.organizationId;

    if (typeof opts.search === 'string' && opts.search.trim()) {
      const term = opts.search.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where: where as never }),
      this.prisma.user.findMany({
        where: where as never,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => this.toDomain(r)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    } as PaginatedResult<User>;
  }

  async existsByEmail(email: string): Promise<boolean> {
    const found = await this.prisma.user.findFirst({
      where: {
        email: { equals: likeLiteral(email.trim()), mode: 'insensitive' },
        ...this.liveOnly,
      },
      select: { id: true },
    });
    return found !== null;
  }
}
