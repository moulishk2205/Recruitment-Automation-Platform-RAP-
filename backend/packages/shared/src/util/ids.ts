import { randomUUID } from 'node:crypto';

/** Generate a v4 UUID. Used for entity ids and correlation ids. */
export function generateId(): string {
  return randomUUID();
}

/**
 * Human-friendly reference generator, e.g. `REQ-2026-0007`.
 * Deterministic given (prefix, year, sequence) so it can be reproduced in seeds
 * and tests.
 */
export function reference(prefix: string, year: number, sequence: number): string {
  return `${prefix}-${year}-${String(sequence).padStart(4, '0')}`;
}

const REQ_ID_RE = /^RQ-(\d{2})-(\d{7})$/i;

/**
 * Requirement public ID — `RQ-YY-NNNNNNN` (recruiter workflow v2).
 * `year` is a 4-digit calendar year; the last two digits are used. `sequence`
 * is a 7-digit zero-padded number. The backend owns generation; this is the
 * canonical value stored on `Requirement.reference` and shown to recruiters.
 */
export function formatReqId(year: number, sequence: number): string {
  return `RQ-${String(year % 100).padStart(2, '0')}-${String(sequence).padStart(7, '0')}`;
}

/** Extract the 7-digit sequence from an `RQ-YY-NNNNNNN` reference, or null. */
export function reqIdSequence(ref: string): number | null {
  const m = REQ_ID_RE.exec(ref);
  return m ? Number(m[2]) : null;
}

/** Two-digit year of an `RQ-YY-NNNNNNN` reference, or null. */
export function reqIdYear(ref: string): number | null {
  const m = REQ_ID_RE.exec(ref);
  return m ? Number(m[1]) : null;
}

export function isReqId(ref: string): boolean {
  return REQ_ID_RE.test(ref);
}
