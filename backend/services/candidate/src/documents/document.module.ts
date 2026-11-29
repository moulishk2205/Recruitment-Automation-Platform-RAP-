import { PrismaDocumentRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { DocumentController } from './document.controller';
import { DOCUMENT_REPOSITORY, InMemoryDocumentRepository } from './document.repository';
import { DocumentService } from './document.service';

/**
 * Documents feature (RAP §5 /documents). Uses the global StorageProvider for
 * signed URLs; enforces sensitive-document access + audit. DOCUMENT_REPOSITORY →
 * in-memory dev adapter.
 */
@Module({
  controllers: [DocumentController],
  providers: [
    DocumentService,
    repositoryProvider(DOCUMENT_REPOSITORY, InMemoryDocumentRepository, PrismaDocumentRepository),
  ],
  exports: [DocumentService],
})
export class DocumentModule {}
