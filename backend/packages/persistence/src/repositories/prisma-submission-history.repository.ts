import { Injectable } from '@nestjs/common';
import type {
  SubmissionHistoryRecord,
  SubmissionHistoryRepository,
  SubmissionHistoryResult,
} from '@rap/admin';
import { PrismaService } from '../prisma.service';

/**
 * Read-only adapter over ClientSubmissionRecord. Rows are written only by the
 * RAP_DB import script, never by the API.
 */
@Injectable()
export class PrismaSubmissionHistoryRepository implements SubmissionHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async all(): Promise<SubmissionHistoryResult> {
    const rows = await this.prisma.clientSubmissionRecord.findMany({
      orderBy: [{ submittedOn: { sort: 'desc', nulls: 'last' } }, { sourceRow: 'asc' }],
    });

    let lastImportedAt: Date | null = null;
    const records: SubmissionHistoryRecord[] = rows.map((row) => {
      if (!lastImportedAt || row.updatedAt > lastImportedAt) lastImportedAt = row.updatedAt;
      return {
        id: row.id,
        sourceFile: row.sourceFile,
        sourceSheet: row.sourceSheet,
        sourceRow: row.sourceRow,
        serialNo: row.serialNo,
        submittedOn: row.submittedOn ? row.submittedOn.toISOString().slice(0, 10) : null,
        dateRaw: row.dateRaw,
        dateIssue: row.dateIssue,
        vendor: row.vendor,
        clientRaw: row.clientRaw,
        client: row.client,
        intermediary: row.intermediary,
        jobTitle: row.jobTitle,
        roleFamily: row.roleFamily,
        seniority: row.seniority,
        locationRaw: row.locationRaw,
        city: row.city,
        state: row.state,
        region: row.region,
        country: row.country,
        workMode: row.workMode,
        consultantName: row.consultantName,
        rateRaw: row.rateRaw,
        rateAmount: row.rateAmount,
        taxTerm: row.taxTerm,
        feedbackRaw: row.feedbackRaw,
        outcome: row.outcome,
        recruiterName: row.recruiterName,
      };
    });

    return {
      records,
      total: records.length,
      lastImportedAt: lastImportedAt ? (lastImportedAt as Date).toISOString() : null,
    };
  }
}
