import { HttpStatus, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { RequirementService } from '@rap/employer';
import {
  AI_SERVICE_CLIENT,
  AiServiceClient,
  ImportUrlSkip,
  ResumeUploadFile,
  UploadResumesResult,
} from '@rap/integrations';
import {
  AUDIT_RECORDER,
  AppException,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  CandidateSource,
  ErrorCode,
  FieldIssue,
} from '@rap/shared';
import {
  CandidateIngestionService,
  RankedCandidatePayload,
} from '../ai-jobs/candidate-ingestion.service';
import { toAiRequirementContext } from '../ai-sourcing-run.service';
import {
  BLOCKED_DOMAIN,
  MAX_IMPORT_URLS,
  MAX_RESUME_BYTES,
  MAX_RESUME_FILES,
  RESUME_CONTENT_TYPES,
  RESUME_INBOX_SOURCES,
  ResumeInboxSourceValue,
  blockedDomainOf,
  blockedDomainReason,
  fileExtension,
  importUrlProblem,
  safeFileName,
} from './candidate-import.policy';

/** Response of `POST /requirements/:reqId/candidates/import-urls`. */
export interface ImportUrlsOutcome {
  /** People saved to the requirement: `created + updated`. */
  imported: number;
  created: number;
  /** Already on the requirement; refreshed rather than duplicated. */
  updated: number;
  /** One entry per URL that produced no saved candidate, in request order. */
  skipped: ImportUrlSkip[];
}

/** An uploaded file as multer's memory storage hands it over. */
export interface UploadedResumeFile {
  originalname: string;
  size: number;
  buffer: Buffer;
  mimetype?: string;
}

/**
 * Codes the backend adds to `skipped` itself. BLOCKED_DOMAIN and
 * NOT_A_CANDIDATE share the agents service's meaning; SAVE_FAILED is the one
 * failure only the backend can have.
 */
const NOT_A_CANDIDATE = 'NOT_A_CANDIDATE';
const SAVE_FAILED = 'SAVE_FAILED';

/**
 * Candidates a recruiter brings in by hand: public web pages by URL, and resume
 * files for the resume inbox.
 *
 * Both feed the same places a sourcing run does. Imported pages come back from
 * the agents service in the sourcing result shape and are persisted by
 * `CandidateIngestionService` — the same mapping, dedupe and provenance the
 * sourcing callback uses — so a person imported by URL and later found by a run
 * is one row. Resumes land in the inbox folder the `ResumeInboxSource` reads on
 * the next run.
 *
 * Nothing here fetches a page. The agents service does, under its polite-access
 * rules; this service decides what may be sent there and never sends a blocked
 * job board or a private-network address.
 */
@Injectable()
export class CandidateImportService {
  constructor(
    private readonly requirements: RequirementService,
    private readonly ingestion: CandidateIngestionService,
    @Inject(AI_SERVICE_CLIENT) private readonly ai: AiServiceClient,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async importUrls(
    reqIdOrId: string,
    urls: string[],
    actor?: AuthenticatedActor,
  ): Promise<ImportUrlsOutcome> {
    this.assertConfigured();
    const requested = this.importableUrls(urls);
    const requirement = await this.requirements.getEntityByReqId(reqIdOrId);

    // Blocked job boards are answered here and never reach the agents service.
    const skipped: ImportUrlSkip[] = [];
    const toFetch: string[] = [];
    for (const url of requested) {
      const domain = blockedDomainOf(new URL(url).hostname);
      if (domain) skipped.push({ url, code: BLOCKED_DOMAIN, reason: blockedDomainReason(domain) });
      else toFetch.push(url);
    }

    let ranked: RankedCandidatePayload[] = [];
    if (toFetch.length) {
      const result = await this.ai.importUrls({
        requirementId: requirement.id,
        requirement: toAiRequirementContext(requirement),
        urls: toFetch,
      });
      ranked = this.rows(result?.rankedCandidates);
      skipped.push(...this.skips(result?.skipped));
    }

    /*
     * One person at a time, so a row ingestion could not save is reported
     * against its own URL instead of vanishing from an aggregate count. An
     * import is at most five pages, so this costs nothing measurable.
     */
    let created = 0;
    let updated = 0;
    for (const row of ranked) {
      const outcome = await this.ingestion.ingest(requirement.id, [row], actor?.id ?? null);
      created += outcome.created;
      updated += outcome.updated;
      const url = this.rowUrl(row);
      if (outcome.skippedSynthetic > 0) {
        skipped.push({
          url,
          code: NOT_A_CANDIDATE,
          reason: 'The page only lists a reserved example address, not a real person.',
        });
      } else if (outcome.skippedUnusable > 0) {
        skipped.push({
          url,
          code: NOT_A_CANDIDATE,
          reason: 'No name or email address could be identified on this page.',
        });
      } else if (outcome.failed > 0) {
        skipped.push({
          url,
          code: SAVE_FAILED,
          reason:
            'A candidate was found on this page but could not be saved. Try importing it again.',
        });
      }
    }

    await this.audit.record({
      action: AuditAction.AI_RECOMMENDATION_GENERATED,
      actorId: actor?.id ?? null,
      targetType: 'Requirement',
      targetId: requirement.id,
      // Counts only: a URL can identify a person, so none are recorded.
      metadata: {
        source: CandidateSource.WEB,
        urlCount: requested.length,
        created,
        updated,
        skipped: skipped.length,
      },
    });

    return {
      imported: created + updated,
      created,
      updated,
      skipped: this.inRequestOrder(skipped, requested),
    };
  }

  /**
   * Forward resume files to the agents service's resume inbox.
   *
   * Files of a type the inbox cannot parse, empty or oversized ones are
   * reported in `rejected` and not forwarded; the rest are. The agents
   * service's response is returned as-is, with these local rejections listed
   * ahead of its own.
   */
  async uploadResumes(source: string, files: UploadedResumeFile[]): Promise<UploadResumesResult> {
    this.assertConfigured();
    if (!RESUME_INBOX_SOURCES.includes(source as ResumeInboxSourceValue)) {
      throw this.invalid('source', `source must be one of: ${RESUME_INBOX_SOURCES.join(', ')}`);
    }
    const count = files?.length ?? 0;
    if (count < 1 || count > MAX_RESUME_FILES) {
      throw this.invalid('files', `Upload 1 to ${MAX_RESUME_FILES} resumes at a time.`);
    }

    const accepted: ResumeUploadFile[] = [];
    const rejected: UploadResumesResult['rejected'] = [];
    for (const file of files) {
      const fileName = safeFileName(this.utf8FileName(file.originalname));
      const contentType = RESUME_CONTENT_TYPES[fileExtension(fileName)];
      const bytes = file.buffer?.length ?? 0;
      if (!fileName) {
        rejected.push({ fileName: '', reason: 'The file has no name.' });
      } else if (!contentType) {
        rejected.push({
          fileName,
          reason: `Unsupported file type. Upload ${Object.keys(RESUME_CONTENT_TYPES).join(', ')}.`,
        });
      } else if (bytes === 0) {
        rejected.push({ fileName, reason: 'The file is empty.' });
      } else if (bytes > MAX_RESUME_BYTES) {
        rejected.push({ fileName, reason: `Larger than ${MAX_RESUME_BYTES / (1024 * 1024)} MB.` });
      } else {
        accepted.push({ fileName, content: file.buffer, contentType });
      }
    }

    if (!accepted.length) return { saved: [], duplicates: [], rejected };

    const result = await this.ai.uploadResumes({
      source: source as ResumeInboxSourceValue,
      files: accepted,
    });
    if (!rejected.length) return result;
    return { ...result, rejected: [...rejected, ...(result?.rejected ?? [])] };
  }

  // ------------------------------------------------------------------

  /** 503 rather than a locally invented result, like the other AI routes. */
  private assertConfigured(): void {
    if (!this.ai.configured) {
      throw new ServiceUnavailableException(
        'The AI service is not configured. Set AI_SERVICE_BASE_URL.',
      );
    }
  }

  /** Trimmed, de-duplicated URLs; 400 when any cannot be imported. */
  private importableUrls(urls: unknown): string[] {
    const list = Array.isArray(urls) ? urls : [];
    const issues: FieldIssue[] = [];
    list.forEach((url, i) => {
      const problem = importUrlProblem(url);
      if (problem) issues.push({ field: `urls.${i}`, message: `URL ${i + 1} ${problem}` });
    });
    if (list.length < 1 || list.length > MAX_IMPORT_URLS) {
      issues.unshift({ field: 'urls', message: `Provide 1 to ${MAX_IMPORT_URLS} URLs.` });
    }
    if (issues.length) {
      throw new AppException(ErrorCode.VALIDATION_FAILED, issues[0].message, {
        status: HttpStatus.BAD_REQUEST,
        details: issues,
      });
    }
    return [...new Set(list.map((url) => (url as string).trim()))];
  }

  private invalid(field: string, message: string): AppException {
    return new AppException(ErrorCode.VALIDATION_FAILED, message, {
      status: HttpStatus.BAD_REQUEST,
      details: [{ field, message }],
    });
  }

  private rows(value: unknown): RankedCandidatePayload[] {
    return Array.isArray(value)
      ? (value.filter((row) => row && typeof row === 'object') as RankedCandidatePayload[])
      : [];
  }

  /** The agents service's skip entries, read defensively. */
  private skips(value: unknown): ImportUrlSkip[] {
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
      .map((entry) => ({
        url: this.text(entry.url) ?? '',
        code: this.text(entry.code) ?? 'UNKNOWN',
        reason: this.text(entry.reason) ?? '',
      }));
  }

  private rowUrl(row: RankedCandidatePayload): string {
    const first = Array.isArray(row.provenance) ? row.provenance[0] : null;
    return this.text(row.sourceUrl) ?? this.text(first?.sourceUrl) ?? '';
  }

  /** Stable sort by each URL's position in the request; unknown URLs last. */
  private inRequestOrder(skipped: ImportUrlSkip[], requested: string[]): ImportUrlSkip[] {
    const position = (url: string) => {
      const i = requested.indexOf(url);
      return i === -1 ? requested.length : i;
    };
    return skipped
      .map((entry, i) => ({ entry, i }))
      .sort((a, b) => position(a.entry.url) - position(b.entry.url) || a.i - b.i)
      .map(({ entry }) => entry);
  }

  /**
   * Busboy (under multer) decodes multipart file names as latin1, while
   * browsers send UTF-8, so "José.pdf" arrives as "JosÃ©.pdf". Re-decode, and
   * keep the original when the bytes are not valid UTF-8.
   */
  private utf8FileName(name: string | undefined): string {
    const raw = name ?? '';
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7f]*$/.test(raw)) return raw;
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    return decoded.includes('�') ? raw : decoded;
  }

  private text(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }
}
