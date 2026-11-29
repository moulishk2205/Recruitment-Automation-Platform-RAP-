import { PaginatedResult } from '../dto/paginated-result';

export interface Identifiable {
  id: string;
}

/**
 * Map-backed store used by the development in-memory repository adapters.
 *
 * This is DEV/TEST scaffolding behind the repository interfaces — production
 * persistence (Prisma/Postgres) is owned by the database repository and plugs in
 * behind the same interface (RAP §9). Isolated here so no service depends on it
 * directly.
 */
export class InMemoryStore<T extends Identifiable> {
  private readonly items = new Map<string, T>();

  constructor(seed: T[] = []) {
    for (const item of seed) this.items.set(item.id, item);
  }

  create(entity: T): T {
    this.items.set(entity.id, entity);
    return this.clone(entity);
  }

  findById(id: string): T | undefined {
    const found = this.items.get(id);
    return found ? this.clone(found) : undefined;
  }

  findOne(predicate: (item: T) => boolean): T | undefined {
    for (const item of this.items.values()) {
      if (predicate(item)) return this.clone(item);
    }
    return undefined;
  }

  findAll(): T[] {
    return Array.from(this.items.values()).map((i) => this.clone(i));
  }

  filter(predicate: (item: T) => boolean): T[] {
    return this.findAll().filter(predicate);
  }

  update(id: string, patch: Partial<T>): T | undefined {
    const existing = this.items.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...patch, id } as T;
    this.items.set(id, updated);
    return this.clone(updated);
  }

  delete(id: string): boolean {
    return this.items.delete(id);
  }

  count(predicate?: (item: T) => boolean): number {
    if (!predicate) return this.items.size;
    return this.filter(predicate).length;
  }

  clear(): void {
    this.items.clear();
  }

  /**
   * Apply a predicate filter, optional comparator sort, and page slice.
   * Returns the internal PaginatedResult envelope.
   */
  paginate(
    predicate: (item: T) => boolean,
    page: number,
    pageSize: number,
    compare?: (a: T, b: T) => number,
  ): PaginatedResult<T> {
    let rows = this.filter(predicate);
    if (compare) rows = rows.sort(compare);
    const start = (page - 1) * pageSize;
    return {
      items: rows.slice(start, start + pageSize),
      total: rows.length,
      page,
      pageSize,
    };
  }

  /** Defensive copy so callers can't mutate stored state by reference. */
  private clone(entity: T): T {
    return structuredClone(entity);
  }
}
