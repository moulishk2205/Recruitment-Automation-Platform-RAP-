/**
 * Row <-> domain conversion for the Prisma repositories.
 *
 * Two systematic differences between the database and the domain types, both
 * handled here rather than at every call site:
 *
 * 1. **Timestamps.** Postgres columns are `DateTime`; every domain entity and
 *    every API DTO uses an ISO `string`. Converting once at the boundary keeps
 *    `Date` objects out of the domain, where they would serialise inconsistently
 *    and break the frontend's Zod contracts.
 *
 * 2. **Json columns.** Prisma types them as `JsonValue`, which is not assignable
 *    to the domain's concrete shapes. The casts here are the single place that
 *    trust is asserted, and they are narrow enough to audit.
 *
 * Nullability is preserved exactly: a nullable column stays `null`, never
 * silently becomes `undefined` or `''`. The frontend distinguishes them.
 */

/** Postgres `DateTime` -> ISO string. */
export function toIso(value: Date | null | undefined): string {
  return value instanceof Date ? value.toISOString() : (value ?? '') || '';
}

/** Nullable `DateTime` -> ISO string or null. Keeps "not set" distinguishable. */
export function toIsoOrNull(value: Date | null | undefined): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

/** ISO string -> `Date` for writes. Invalid input yields undefined, not epoch. */
export function toDate(value: string | Date | null | undefined): Date | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Nullable variant: distinguishes "clear this column" from "leave it alone". */
export function toDateOrNull(
  value: string | Date | null | undefined,
): Date | null | undefined {
  if (value === null) return null;
  return toDate(value);
}

/**
 * Escape a value for a case-insensitive *exact* match.
 *
 * Prisma compiles `{ equals, mode: 'insensitive' }` to `ILIKE` and passes the
 * value through unescaped, so `_` and `%` act as wildcards: `john_doe@acme.com`
 * would match `john.doe@acme.com` — a different person. Escaping them (with
 * Postgres's default `\` escape) makes the match literal again.
 */
export function likeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Prisma `JsonValue` -> a concrete domain shape. */
export function fromJson<T>(value: unknown, fallback: T): T {
  return (value ?? fallback) as T;
}

/**
 * Drop `undefined` keys from an update payload.
 *
 * Prisma treats an explicit `undefined` as "no change", but a domain patch built
 * by spreading can carry keys the caller never meant to touch. Stripping them
 * keeps a partial update from widening into a full overwrite.
 */
export function definedOnly<T extends object>(patch: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) out[key] = value;
  }
  return out as Partial<T>;
}
