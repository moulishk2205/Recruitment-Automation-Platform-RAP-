import { Inject, Injectable } from '@nestjs/common';
import { AuthenticatedActor, generateId, PaginatedResult, ResourceNotFoundException } from '@rap/shared';
import {
  FindArticlesOptions,
  KB_REPOSITORY,
  KbArticle,
  KbRepository,
} from './kb-article.entity';

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

/** Knowledge-base / FAQ management (BRD Support portal). */
@Injectable()
export class KbService {
  constructor(@Inject(KB_REPOSITORY) private readonly repo: KbRepository) {}

  list(options: FindArticlesOptions): Promise<PaginatedResult<KbArticle>> {
    return this.repo.list(options);
  }

  async getBySlug(slug: string): Promise<KbArticle> {
    const article = await this.repo.findBySlug(slug);
    if (!article) throw new ResourceNotFoundException('Article', slug);
    return article;
  }

  async create(
    input: { title: string; category: string; body: string; tags?: string[]; published?: boolean },
    actor?: AuthenticatedActor,
  ): Promise<KbArticle> {
    const now = new Date().toISOString();
    return this.repo.create({
      id: generateId(),
      slug: slugify(input.title),
      title: input.title,
      category: input.category,
      body: input.body,
      tags: input.tags ?? [],
      published: input.published ?? false,
      authorId: actor?.id ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(id: string, patch: Partial<KbArticle>): Promise<KbArticle> {
    const updated = await this.repo.update(id, patch);
    if (!updated) throw new ResourceNotFoundException('Article', id);
    return updated;
  }

  async setPublished(id: string, published: boolean): Promise<KbArticle> {
    return this.update(id, { published });
  }
}
