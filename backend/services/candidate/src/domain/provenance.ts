/**
 * One source that contributed a candidate (shared provenance contract).
 *
 * A sourced candidate carries one entry per source it was found on, after the
 * AI service's cross-source dedupe; ingestion unions entries across runs by
 * `source` + `sourceCandidateId`. Stored as the `Candidate.provenance` Json
 * column and returned as-is by the candidate API.
 */
export interface CandidateProvenanceEntry {
  /**
   * Source identifier (a `CandidateSource` value). Kept verbatim even when it is
   * not a known value, so the raw evidence of where a person came from survives
   * when the `source` column has to be null.
   */
  source: string;
  /** Id on that platform: HN comment id, GitHub login, file sha256[:16]. */
  sourceCandidateId: string;
  /** Exact page the person was found on; null for files. */
  sourceUrl: string | null;
  /** ISO-8601 UTC time RAP retrieved it. */
  retrievedAt: string;
  /** How it was obtained (a `ProvenanceMethod` value). */
  method: string;
  /** Short human-readable note, e.g. "GitHub profile @jdoe via REST user search". */
  evidence: string;
}
