import { Injectable } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { RequestContextStore } from '@rap/shared';
import { HttpClient } from '../http/http-client';
import { IntegrationError } from '../http/integration-error';
import {
  AiServiceClient,
  AnalyzeInterviewInput,
  AnalyzeInterviewResult,
  CopilotQueryInput,
  CopilotQueryResult,
  EnrichCandidateInput,
  EnrichCandidateResult,
  EvaluateComplianceRiskInput,
  EvaluateComplianceRiskResult,
  GenerateAnalyticsInsightInput,
  GenerateAnalyticsInsightResult,
  GenerateBooleanSearchInput,
  GenerateBooleanSearchResult,
  GenerateCommunicationDraftInput,
  GenerateCommunicationDraftResult,
  ImportUrlsInput,
  ImportUrlsResult,
  MatchCandidatesInput,
  MatchCandidatesResult,
  ParseRequirementInput,
  ParseRequirementResult,
  ParseResumeInput,
  ParseResumeResult,
  UploadResumesInput,
  UploadResumesResult,
} from './ai-service.contracts';

/**
 * Floor for the slow recruiter-import calls. Importing fetches up to five pages
 * at a deliberately low rate (robots.txt first, one host at a time) and parses
 * each, so the default per-call timeout is far too short for it.
 */
const IMPORT_TIMEOUT_MS = 60_000;

/**
 * HTTP adapter for the FastAPI AI service (RAP §10). All calls carry timeout,
 * retry, and correlation-id propagation via HttpClient. When AI_SERVICE_BASE_URL
 * is empty the client is "unconfigured" and every call throws a structured
 * NOT_CONFIGURED IntegrationError (so callers can fall back gracefully) — this is
 * a labelled boundary, not a fake implementation.
 */
@Injectable()
export class HttpAiServiceClient implements AiServiceClient {
  private readonly http: HttpClient;
  private readonly importTimeoutMs: number;

  constructor(config: AppConfigService) {
    // A longer configured timeout is honoured; the import floor never shortens it.
    this.importTimeoutMs = Math.max(config.ai.timeoutMs ?? 0, IMPORT_TIMEOUT_MS);
    this.http = new HttpClient({
      service: 'ai-service',
      baseUrl: config.ai.baseUrl,
      apiKey: config.ai.apiKey,
      timeoutMs: config.ai.timeoutMs,
      maxRetries: config.ai.maxRetries,
    });
  }

  get configured(): boolean {
    return this.http.configured;
  }

  parseRequirement(input: ParseRequirementInput): Promise<ParseRequirementResult> {
    return this.post('v1/parse-requirement', input);
  }
  parseResume(input: ParseResumeInput): Promise<ParseResumeResult> {
    return this.post('v1/parse-resume', input);
  }
  matchCandidates(input: MatchCandidatesInput): Promise<MatchCandidatesResult> {
    return this.post('v1/match-candidates', input);
  }
  enrichCandidate(input: EnrichCandidateInput): Promise<EnrichCandidateResult> {
    return this.post('v1/enrich-candidate', input);
  }
  generateBooleanSearch(input: GenerateBooleanSearchInput): Promise<GenerateBooleanSearchResult> {
    return this.post('v1/boolean-search', input);
  }
  evaluateComplianceRisk(input: EvaluateComplianceRiskInput): Promise<EvaluateComplianceRiskResult> {
    return this.post('v1/compliance-risk', input);
  }
  generateCommunicationDraft(
    input: GenerateCommunicationDraftInput,
  ): Promise<GenerateCommunicationDraftResult> {
    return this.post('v1/communication-draft', input);
  }
  generateAnalyticsInsight(
    input: GenerateAnalyticsInsightInput,
  ): Promise<GenerateAnalyticsInsightResult> {
    return this.post('v1/analytics-insight', input);
  }

  copilotQuery(input: CopilotQueryInput): Promise<CopilotQueryResult> {
    return this.post('v1/copilot/query', input);
  }
  analyzeInterview(input: AnalyzeInterviewInput): Promise<AnalyzeInterviewResult> {
    return this.post('v1/interview/analyze', input);
  }

  /**
   * Import recruiter-supplied public pages.
   *
   * Never retried: a retry re-fetches every page from the people who host it,
   * which is exactly the load the polite-fetching rules exist to avoid, and a
   * timeout here usually means the pages were slow rather than the call lost.
   */
  importUrls(input: ImportUrlsInput): Promise<ImportUrlsResult> {
    return this.http.request<ImportUrlsResult>({
      method: 'POST',
      path: 'v1/import-urls',
      body: input,
      timeoutMs: this.importTimeoutMs,
      maxRetries: 0,
    });
  }

  /**
   * Forward resume files to the resume inbox as multipart/form-data.
   *
   * Never retried either: the inbox dedupes by sha256, so a retry after an
   * upload that did land would report every file as a duplicate and the
   * recruiter would be told nothing was saved.
   */
  uploadResumes(input: UploadResumesInput): Promise<UploadResumesResult> {
    return this.http.request<UploadResumesResult>({
      method: 'POST',
      path: 'v1/resume-inbox',
      multipart: {
        fields: { source: input.source },
        files: input.files.map((file) => ({
          field: 'files',
          fileName: file.fileName,
          content: file.content,
          contentType: file.contentType,
        })),
      },
      timeoutMs: this.importTimeoutMs,
      maxRetries: 0,
    });
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return this.http.request<T>({ method: 'POST', path, body });
  }
}

/** Re-export for callers that want to detect the unconfigured case. */
export { IntegrationError };
export function currentCorrelationId(): string | undefined {
  return RequestContextStore.correlationId;
}
