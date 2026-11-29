import { AuditRecorder, DocumentStatus, ForbiddenActionException } from '@rap/shared';
import { DocumentMeta, DocumentType } from './document.entity';
import { InMemoryDocumentRepository } from './document.repository';
import { DocumentService } from './document.service';

const fakeStorage = {
  createUploadTarget: jest.fn().mockResolvedValue({ url: 'https://upload', fields: {} }),
  createDownloadUrl: jest.fn().mockResolvedValue('https://signed-download'),
};

/** Test fixture: a validated document already on file for a candidate. */
function fixtureDoc(p: Partial<DocumentMeta> & Pick<DocumentMeta, 'id' | 'type' | 'fileName' | 'sensitive'>): DocumentMeta {
  const now = new Date().toISOString();
  return {
    ownerType: 'CANDIDATE',
    ownerId: 'cand-fixture',
    status: DocumentStatus.VALID,
    storageKey: `candidates/cand-fixture/${p.fileName}`,
    expiresAt: null,
    uploadedById: 'usr-recruiter',
    createdAt: now,
    updatedAt: now,
    ...p,
  };
}

describe('DocumentService — sensitive access + required docs', () => {
  let service: DocumentService;
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    const repo = new InMemoryDocumentRepository();
    await repo.create(fixtureDoc({ id: 'doc-resume', type: DocumentType.RESUME, fileName: 'resume.pdf', sensitive: false }));
    await repo.create(fixtureDoc({ id: 'doc-visa', type: DocumentType.VISA, fileName: 'i797.pdf', sensitive: true }));
    service = new DocumentService(repo, fakeStorage as never, audit as unknown as AuditRecorder);
    jest.clearAllMocks();
  });

  it('registers a required PSA document as MISSING (rule 17)', async () => {
    const doc = await service.registerRequired('SUBMISSION', 'sub-1', DocumentType.PSA);
    expect(doc.status).toBe(DocumentStatus.MISSING);
    expect(doc.type).toBe(DocumentType.PSA);
  });

  it('DENIES access to a sensitive document without document:read_sensitive', async () => {
    await expect(service.authorizeAccess('doc-visa', false)).rejects.toBeInstanceOf(
      ForbiddenActionException,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'DOCUMENT_DOWNLOAD_ATTEMPT', success: false }),
    );
    expect(fakeStorage.createDownloadUrl).not.toHaveBeenCalled();
  });

  it('ALLOWS access to a sensitive document with the permission, and audits it', async () => {
    const res = await service.authorizeAccess('doc-visa', true, { id: 'usr-rm' });
    expect(res.downloadUrl).toBe('https://signed-download');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'DOCUMENT_ACCESS', success: true }),
    );
  });

  it('allows access to a non-sensitive document without the permission', async () => {
    const res = await service.authorizeAccess('doc-resume', false);
    expect(res.fileName).toBe('resume.pdf');
  });
});
