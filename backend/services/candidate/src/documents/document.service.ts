import { Inject, Injectable } from '@nestjs/common';
import { STORAGE_PROVIDER, StorageProvider, UploadTarget } from '@rap/integrations';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  DocumentStatus,
  ForbiddenActionException,
  generateId,
  ResourceNotFoundException,
} from '@rap/shared';
import {
  documentStateMachine,
  DocumentMeta,
  DocumentType,
  isSensitiveType,
} from './document.entity';
import { DOCUMENT_REPOSITORY, DocumentRepository } from './document.repository';

export interface InitiateUploadInput {
  ownerType: 'CANDIDATE' | 'SUBMISSION';
  ownerId: string;
  type: DocumentType;
  fileName: string;
  contentType: string;
}

/**
 * Document metadata + secure access service (RAP §5 /documents, §12, §20).
 * The raw storage URL is NEVER returned by list/read endpoints; a signed
 * download URL is issued only through `authorizeAccess`, which enforces the
 * sensitive-document permission and audits every attempt.
 */
@Injectable()
export class DocumentService {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async initiateUpload(
    input: InitiateUploadInput,
    actor?: AuthenticatedActor,
  ): Promise<{ document: DocumentMeta; uploadTarget: UploadTarget }> {
    const key = `${input.ownerType.toLowerCase()}s/${input.ownerId}/${generateId()}-${input.fileName}`;
    const uploadTarget = await this.storage.createUploadTarget(key, input.contentType);
    const now = new Date().toISOString();
    const document = await this.repo.create({
      id: generateId(),
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      type: input.type,
      status: DocumentStatus.MISSING,
      fileName: input.fileName,
      storageKey: key,
      sensitive: isSensitiveType(input.type),
      expiresAt: null,
      uploadedById: actor?.id ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { document, uploadTarget };
  }

  /**
   * Register a REQUIRED document as MISSING (no upload yet). Used by the offer
   * workflow to open PSA + W-9 requirements on selection (RAP business rule 17).
   */
  async registerRequired(
    ownerType: 'CANDIDATE' | 'SUBMISSION',
    ownerId: string,
    type: DocumentType,
  ): Promise<DocumentMeta> {
    const now = new Date().toISOString();
    return this.repo.create({
      id: generateId(),
      ownerType,
      ownerId,
      type,
      status: DocumentStatus.MISSING,
      fileName: `${type.toLowerCase()}.pdf`,
      storageKey: '',
      sensitive: isSensitiveType(type),
      expiresAt: null,
      uploadedById: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  async completeUpload(id: string): Promise<DocumentMeta> {
    const doc = await this.getOrThrow(id);
    documentStateMachine.assert(doc.status, DocumentStatus.UPLOADED);
    return (await this.repo.update(id, { status: DocumentStatus.UPLOADED }))!;
  }

  listForOwner(ownerType: string, ownerId: string): Promise<DocumentMeta[]> {
    return this.repo.listForOwner(ownerType, ownerId);
  }

  async transitionStatus(id: string, to: DocumentStatus, expiresAt?: string): Promise<DocumentMeta> {
    const doc = await this.getOrThrow(id);
    documentStateMachine.assert(doc.status, to);
    return (await this.repo.update(id, { status: to, expiresAt: expiresAt ?? doc.expiresAt }))!;
  }

  /**
   * Authorize access to a document and return a short-lived download URL.
   * Sensitive documents require the `document:read_sensitive` permission.
   */
  async authorizeAccess(
    id: string,
    canReadSensitive: boolean,
    actor?: AuthenticatedActor,
  ): Promise<{ downloadUrl: string; fileName: string }> {
    const doc = await this.getOrThrow(id);
    if (doc.sensitive && !canReadSensitive) {
      await this.audit.record({
        action: AuditAction.DOCUMENT_DOWNLOAD_ATTEMPT,
        actorId: actor?.id ?? null,
        targetType: 'Document',
        targetId: id,
        success: false,
        metadata: { denied: true, reason: 'missing document:read_sensitive' },
      });
      throw new ForbiddenActionException('You are not authorized to access this sensitive document.');
    }
    const downloadUrl = await this.storage.createDownloadUrl(doc.storageKey);
    await this.audit.record({
      action: AuditAction.DOCUMENT_ACCESS,
      actorId: actor?.id ?? null,
      targetType: 'Document',
      targetId: id,
      success: true,
      metadata: { type: doc.type },
    });
    return { downloadUrl, fileName: doc.fileName };
  }

  private async getOrThrow(id: string): Promise<DocumentMeta> {
    const doc = await this.repo.findById(id);
    if (!doc) throw new ResourceNotFoundException('Document', id);
    return doc;
  }
}
