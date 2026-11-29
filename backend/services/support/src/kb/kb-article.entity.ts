import { Injectable } from '@nestjs/common';
import { InMemoryStore, PaginatedResult } from '@rap/shared';

/** Knowledge-base / FAQ article (BRD Support portal — KB management). */
export interface KbArticle {
  id: string;
  slug: string;
  title: string;
  category: string;
  body: string;
  tags: string[];
  published: boolean;
  authorId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FindArticlesOptions {
  page: number;
  pageSize: number;
  search?: string;
  category?: string;
  includeUnpublished?: boolean;
}

export interface KbRepository {
  create(article: KbArticle): Promise<KbArticle>;
  findById(id: string): Promise<KbArticle | null>;
  findBySlug(slug: string): Promise<KbArticle | null>;
  update(id: string, patch: Partial<KbArticle>): Promise<KbArticle | null>;
  list(options: FindArticlesOptions): Promise<PaginatedResult<KbArticle>>;
}

export const KB_REPOSITORY = Symbol('KB_REPOSITORY');

@Injectable()
export class InMemoryKbRepository implements KbRepository {
  private readonly store = new InMemoryStore<KbArticle>();

  async create(article: KbArticle): Promise<KbArticle> {
    return this.store.create(article);
  }
  async findById(id: string): Promise<KbArticle | null> {
    return this.store.findById(id) ?? null;
  }
  async findBySlug(slug: string): Promise<KbArticle | null> {
    return this.store.findOne((a) => a.slug === slug) ?? null;
  }
  async update(id: string, patch: Partial<KbArticle>): Promise<KbArticle | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async list(options: FindArticlesOptions): Promise<PaginatedResult<KbArticle>> {
    const search = options.search?.toLowerCase();
    const predicate = (a: KbArticle): boolean => {
      if (!options.includeUnpublished && !a.published) return false;
      if (options.category && a.category !== options.category) return false;
      if (search) {
        const hay = `${a.title} ${a.body} ${a.tags.join(' ')} ${a.category}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    };
    const compare = (a: KbArticle, b: KbArticle): number =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    return this.store.paginate(predicate, options.page, options.pageSize, compare);
  }
}
