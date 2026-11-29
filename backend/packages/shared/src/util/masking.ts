/**
 * PII masking helpers (RAP §12: never expose SSN / sensitive documents through
 * ordinary endpoints). These produce display-safe values; sensitive fields are
 * masked by default and only revealed to callers holding the relevant
 * `*:read_sensitive` permission.
 */

/** `***-**-6789` for a 9-digit SSN; never returns the full value. */
export function maskSsn(ssn: string | null | undefined): string | null {
  if (!ssn) return null;
  const digits = ssn.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `***-**-${digits.slice(-4)}`;
}

/** `j***e@example.com` */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const head = local.charAt(0);
  const tail = local.length > 1 ? local.charAt(local.length - 1) : '';
  return `${head}***${tail}@${domain}`;
}

/** `(***) ***-1234` */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `(***) ***-${digits.slice(-4)}`;
}

/** Generic tail-reveal mask for tax IDs / EIN etc. */
export function maskTail(value: string | null | undefined, revealed = 4): string | null {
  if (!value) return null;
  if (value.length <= revealed) return '*'.repeat(value.length);
  return '*'.repeat(value.length - revealed) + value.slice(-revealed);
}
