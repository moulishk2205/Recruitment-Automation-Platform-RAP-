-- Candidate provenance: where and when RAP found each sourced person.
--   sourceUrl  exact page the person was found on (HN comment, GitHub profile); NULL for files
--   sourcedAt  when RAP retrieved it from the primary source
--   provenance one entry per contributing source after cross-source dedupe:
--              [{ source, sourceCandidateId, sourceUrl, retrievedAt, method, evidence }]
-- Additive only: existing rows get NULL / '[]' and keep working unchanged.

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "provenance" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "sourceUrl" TEXT,
ADD COLUMN     "sourcedAt" TIMESTAMP(3);
