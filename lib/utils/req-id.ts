/**
 * Requirement ID presentation.
 *
 * The spec calls for `RQ-YY-NNNNNNN`. The backend currently issues
 * `REQ-YYYY-NNNN` on `Requirement.reference` and we do not change the backend,
 * so this module is the single place that maps between the two.
 *
 *   backend reference   REQ-2026-0001
 *   displayed / routed  RQ-26-0000001
 *
 * The mapping is lossless and bidirectional: the same requirement always
 * produces the same public id, and a public id from a URL always resolves back
 * to exactly one requirement. Display, routing, search, and export all use the
 * public form so a recruiter can say "check RQ-26-0000045" and every surface —
 * including the address bar — agrees.
 *
 * When the backend adopts `RQ-YY-NNNNNNN` natively, `toPublicReqId` becomes an
 * identity function and nothing else changes.
 */

/** Matches the backend's current reference format, e.g. `REQ-2026-0001`. */
const BACKEND_REF = /^REQ-(\d{4})-(\d+)$/i;

/** Matches the public format, e.g. `RQ-26-0000001`. */
const PUBLIC_REF = /^RQ-(\d{2})-(\d{7})$/i;

/**
 * `REQ-2026-0001` → `RQ-26-0000001`.
 *
 * A reference that already matches the public format is returned unchanged, so
 * this is safe to call on data from either backend generation. Anything
 * unrecognised is passed through untouched rather than mangled — an unexpected
 * format should look odd, not silently become a different id.
 */
export function toPublicReqId(reference: string | null | undefined): string {
  if (!reference) return "";
  if (PUBLIC_REF.test(reference)) return reference.toUpperCase();

  const match = BACKEND_REF.exec(reference);
  if (!match) return reference;

  const [, year, sequence] = match;
  return `RQ-${year!.slice(-2)}-${sequence!.padStart(7, "0")}`;
}

/**
 * `RQ-26-0000001` → `REQ-2026-0001`.
 *
 * Used when a public id arrives from the URL and must be matched against
 * backend data. Century is inferred as 2000-based, which is correct for every
 * year this system will plausibly run.
 */
export function toBackendReference(publicId: string | null | undefined): string {
  if (!publicId) return "";
  const match = PUBLIC_REF.exec(publicId);
  if (!match) return publicId;

  const [, year, sequence] = match;
  return `REQ-20${year}-${String(Number(sequence)).padStart(4, "0")}`;
}

/**
 * True when a requirement is the one identified by `publicId`.
 *
 * Compares on the normalised public form so it works regardless of which
 * format the caller holds.
 */
export function matchesReqId(
  requirement: { reference: string; id: string },
  publicId: string,
): boolean {
  const wanted = publicId.toUpperCase();
  return (
    toPublicReqId(requirement.reference).toUpperCase() === wanted ||
    requirement.reference.toUpperCase() === wanted ||
    requirement.id.toUpperCase() === wanted
  );
}
