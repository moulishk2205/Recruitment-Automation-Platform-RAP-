import { AuditAction } from '../enums/platform.enums';

/**
 * A recorded audit event (RAP §12). Cross-cutting: the contract lives in shared
 * so any module can emit one without depending on the admin service. The
 * concrete recorder + storage + read API live in services/admin.
 */
export interface AuditEvent {
  action: AuditAction;
  /** Who performed it (user id); null for system/unauthenticated events. */
  actorId?: string | null;
  actorRoles?: string[];
  /** What was acted upon. */
  targetType?: string;
  targetId?: string;
  /** Non-sensitive contextual detail (never SSN/tokens/secrets — redacted on write). */
  metadata?: Record<string, unknown>;
  /** Correlation id; filled from RequestContextStore when omitted. */
  correlationId?: string;
  ip?: string;
  /** Outcome flag for security events (e.g. login failure). */
  success?: boolean;
}

export interface AuditRecord extends AuditEvent {
  id: string;
  timestamp: string;
}

/**
 * Emitting side. Fire-and-forget: recording must never break the request path,
 * so implementations swallow their own failures (and log them).
 */
export interface AuditRecorder {
  record(event: AuditEvent): Promise<void>;
}

/** DI token for the AuditRecorder implementation. */
export const AUDIT_RECORDER = Symbol('AUDIT_RECORDER');
