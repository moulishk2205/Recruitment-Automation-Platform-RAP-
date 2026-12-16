import { Injectable } from '@nestjs/common';

/**
 * One historical client submission, imported from the vendor-wise
 * "Client Submission Report" workbooks (see RAP_DB/scripts/import_client_submissions.py).
 *
 * Normalized columns sit next to the raw cell text they came from, so the UI can
 * always show what the sheet actually said. `null` means the sheet did not record
 * it; the importer never guesses.
 */
export interface SubmissionHistoryRecord {
  id: string;
  sourceFile: string;
  sourceSheet: string;
  sourceRow: number;
  serialNo: number | null;
  /** ISO date (YYYY-MM-DD), or null when the sheet's date was missing or invalid. */
  submittedOn: string | null;
  dateRaw: string | null;
  /** Why submittedOn is null: "Missing", "Unreadable", "Invalid Excel date", "Outside report period". */
  dateIssue: string | null;
  /** Vendor / partner the consultant was submitted through (the sheet name). */
  vendor: string;
  clientRaw: string | null;
  /** End client, normalized. */
  client: string | null;
  /** Companies between the vendor and the end client ("Mastek" in "Mastek / State Street"). */
  intermediary: string | null;
  jobTitle: string;
  roleFamily: string;
  seniority: string;
  locationRaw: string | null;
  city: string | null;
  state: string | null;
  region: string | null;
  country: string | null;
  workMode: string;
  consultantName: string | null;
  rateRaw: string | null;
  rateAmount: number | null;
  taxTerm: string | null;
  feedbackRaw: string | null;
  outcome: string;
  recruiterName: string | null;
}

export interface SubmissionHistoryResult {
  records: SubmissionHistoryRecord[];
  total: number;
  /** When the newest row was imported or re-imported; null when the table is empty. */
  lastImportedAt: string | null;
}

export const SUBMISSION_HISTORY_REPOSITORY = Symbol('SUBMISSION_HISTORY_REPOSITORY');

export interface SubmissionHistoryRepository {
  all(): Promise<SubmissionHistoryResult>;
}

/**
 * In-memory adapter. History only exists once the workbooks are imported into
 * the database, so without PERSISTENCE_DRIVER=prisma there is nothing to show,
 * and the screen renders its empty state rather than invented rows.
 */
@Injectable()
export class InMemorySubmissionHistoryRepository implements SubmissionHistoryRepository {
  async all(): Promise<SubmissionHistoryResult> {
    return { records: [], total: 0, lastImportedAt: null };
  }
}
