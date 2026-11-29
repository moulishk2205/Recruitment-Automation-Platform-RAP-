import { DocumentStatus, StateMachine } from '@rap/shared';

export type DocumentOwnerType = 'CANDIDATE' | 'SUBMISSION';

export enum DocumentType {
  RESUME = 'RESUME',
  I9 = 'I9',
  VISA = 'VISA',
  WORK_AUTH = 'WORK_AUTH',
  PSA = 'PSA',
  W9 = 'W9',
  NCA = 'NCA',
  RATE_CONFIRMATION = 'RATE_CONFIRMATION',
  CERTIFICATION = 'CERTIFICATION',
  OTHER = 'OTHER',
}

/** Document metadata (RAP §5 /documents, §9). The file itself lives in storage. */
export interface DocumentMeta {
  id: string;
  ownerType: DocumentOwnerType;
  ownerId: string;
  type: DocumentType;
  status: DocumentStatus;
  fileName: string;
  storageKey: string;
  /** Sensitive docs (visa, I-9, SSN evidence) require *:read_sensitive to access. */
  sensitive: boolean;
  expiresAt: string | null;
  uploadedById: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Legal document-status transitions (RAP §6). */
export const documentStateMachine = new StateMachine<DocumentStatus>('Document', {
  [DocumentStatus.MISSING]: [DocumentStatus.UPLOADED],
  [DocumentStatus.UPLOADED]: [DocumentStatus.UNDER_REVIEW, DocumentStatus.VALID, DocumentStatus.REJECTED],
  [DocumentStatus.UNDER_REVIEW]: [DocumentStatus.VALID, DocumentStatus.REJECTED],
  [DocumentStatus.VALID]: [DocumentStatus.EXPIRED, DocumentStatus.UNDER_REVIEW],
  [DocumentStatus.EXPIRED]: [DocumentStatus.UPLOADED],
  [DocumentStatus.REJECTED]: [DocumentStatus.UPLOADED],
});

const SENSITIVE_TYPES = new Set<DocumentType>([
  DocumentType.I9,
  DocumentType.VISA,
  DocumentType.WORK_AUTH,
  DocumentType.W9,
]);

export function isSensitiveType(type: DocumentType): boolean {
  return SENSITIVE_TYPES.has(type);
}
