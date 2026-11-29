import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';
import { DocumentMeta } from './document.entity';

export interface DocumentRepository {
  create(doc: DocumentMeta): Promise<DocumentMeta>;
  findById(id: string): Promise<DocumentMeta | null>;
  update(id: string, patch: Partial<DocumentMeta>): Promise<DocumentMeta | null>;
  listForOwner(ownerType: string, ownerId: string): Promise<DocumentMeta[]>;
}

export const DOCUMENT_REPOSITORY = Symbol('DOCUMENT_REPOSITORY');

@Injectable()
export class InMemoryDocumentRepository implements DocumentRepository {
  private readonly store = new InMemoryStore<DocumentMeta>();

  async create(doc: DocumentMeta): Promise<DocumentMeta> {
    return this.store.create(doc);
  }
  async findById(id: string): Promise<DocumentMeta | null> {
    return this.store.findById(id) ?? null;
  }
  async update(id: string, patch: Partial<DocumentMeta>): Promise<DocumentMeta | null> {
    return this.store.update(id, { ...patch, updatedAt: new Date().toISOString() }) ?? null;
  }
  async listForOwner(ownerType: string, ownerId: string): Promise<DocumentMeta[]> {
    return this.store.filter((d) => d.ownerType === ownerType && d.ownerId === ownerId);
  }
}
