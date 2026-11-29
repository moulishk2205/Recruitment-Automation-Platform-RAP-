import type { PaginatedResult } from '@rap/shared';
import { definedOnly, toIso, toIsoOrNull } from './mappers';

/**
 * Shared behaviour for the Prisma repositories.
 *
 * Nearly every RAP repository is the same shape — create / findById / update /
 * list — differing only in which columns are timestamps, which are Json, and
 * what a list query filters on. Without a base, that shape is copied twenty-odd
 * times and the row↔domain conversion drifts between copies; a single missed
 * `toIso` sends a `Date` to the frontend, where the Zod contract rejects it and
 * the screen renders empty.
 *
 * Subclasses declare their columns and get correct conversion for free.
 */
export abstract class PrismaRepositoryBase<TDomain> {
  /**
   * Non-null `DateTime` columns. Converted to ISO strings on read, back to
   * `Date` on write.
   */
  protected abstract readonly dateFields: readonly string[];

  /**
   * Nullable `DateTime` columns. Kept as `null` rather than `''` — the frontend
   * distinguishes "never happened" from "happened at an unknown time".
   */
  protected readonly nullableDateFields: readonly string[] = [];

  /** Json columns and the value to fall back to when the column is null. */
  protected readonly jsonFields: Readonly<Record<string, unknown>> = {};

  /** Columns a patch may never modify. */
  protected readonly immutableFields: readonly string[] = ['id', 'createdAt'];

  // ------------------------------------------------------------------
  // Row -> domain
  // ------------------------------------------------------------------

  protected toDomain(row: Record<string, unknown>): TDomain {
    const out: Record<string, unknown> = { ...row };

    for (const field of this.dateFields) {
      if (field in out) out[field] = toIso(out[field] as Date | null);
    }
    for (const field of this.nullableDateFields) {
      if (field in out) out[field] = toIsoOrNull(out[field] as Date | null);
    }
    for (const [field, fallback] of Object.entries(this.jsonFields)) {
      if (field in out) out[field] = out[field] ?? fallback;
    }

    return out as TDomain;
  }

  protected toDomainList(rows: Record<string, unknown>[]): TDomain[] {
    return rows.map((row) => this.toDomain(row));
  }

  // ------------------------------------------------------------------
  // Domain -> row
  // ------------------------------------------------------------------

  /** Convert a full entity into a Prisma `create` payload. */
  protected toCreateData(entity: TDomain): Record<string, unknown> {
    const data: Record<string, unknown> = {
      ...(entity as unknown as Record<string, unknown>),
    };

    for (const field of this.dateFields) {
      if (data[field] != null) data[field] = new Date(data[field] as string);
    }
    for (const field of this.nullableDateFields) {
      data[field] = data[field] == null ? null : new Date(data[field] as string);
    }
    for (const [field, fallback] of Object.entries(this.jsonFields)) {
      data[field] = data[field] ?? fallback;
    }

    return data;
  }

  /**
   * Convert a partial patch into a Prisma `update` payload.
   *
   * Drops `undefined` keys so a partial update cannot widen into a full
   * overwrite, and strips immutable columns so a stray `id` in a spread patch
   * cannot attempt to repoint a row.
   */
  protected toUpdateData(patch: Partial<TDomain>): Record<string, unknown> {
    const data = definedOnly({
      ...(patch as unknown as Record<string, unknown>),
    }) as Record<string, unknown>;

    for (const field of this.immutableFields) delete data[field];
    // Postgres stamps `updatedAt` via @updatedAt; a client clock must not win.
    delete data.updatedAt;

    for (const field of [...this.dateFields, ...this.nullableDateFields]) {
      const value = data[field];
      if (typeof value === 'string') data[field] = new Date(value);
    }

    return data;
  }

  // ------------------------------------------------------------------
  // Paging
  // ------------------------------------------------------------------

  /** Clamp caller-supplied paging. An unbounded `pageSize` is a table scan. */
  protected paging(page?: number, pageSize?: number): {
    page: number;
    pageSize: number;
    skip: number;
    take: number;
  } {
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.min(200, Math.max(1, Number(pageSize) || 20));
    return {
      page: safePage,
      pageSize: safeSize,
      skip: (safePage - 1) * safeSize,
      take: safeSize,
    };
  }

  protected paginate(
    rows: Record<string, unknown>[],
    total: number,
    page: number,
    pageSize: number,
  ): PaginatedResult<TDomain> {
    return {
      items: this.toDomainList(rows),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    } as PaginatedResult<TDomain>;
  }

  /**
   * Restrict an incoming sort column to a known-safe set.
   *
   * An arbitrary string reaches Prisma as a column name: unknown values throw,
   * and unindexed ones turn a list into a sort of the whole table.
   */
  protected orderBy(
    sortBy: string | undefined,
    allowed: readonly string[],
    fallback: string,
    sortOrder?: string,
  ): Record<string, 'asc' | 'desc'> {
    const column = allowed.includes(sortBy ?? '') ? (sortBy as string) : fallback;
    return { [column]: sortOrder === 'asc' ? 'asc' : 'desc' };
  }
}
