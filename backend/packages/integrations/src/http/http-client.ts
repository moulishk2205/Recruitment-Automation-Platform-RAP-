import { RequestContextStore } from '@rap/shared';
import { IntegrationError } from './integration-error';

export interface HttpClientOptions {
  service: string;
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

/** One file part of a multipart/form-data request. */
export interface MultipartFile {
  /** Form field name; repeat it to send several files under one field. */
  field: string;
  fileName: string;
  content: Uint8Array;
  contentType?: string;
}

/** A multipart/form-data body: plain text fields plus file parts. */
export interface MultipartBody {
  fields?: Record<string, string>;
  files?: MultipartFile[];
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** JSON body. Ignored when `multipart` is set. */
  body?: unknown;
  /** Sent as multipart/form-data instead of JSON; fetch sets the boundary. */
  multipart?: MultipartBody;
  headers?: Record<string, string>;
  /** Per-call override of the client's timeout, for calls known to be slow. */
  timeoutMs?: number;
  /** Per-call override of the client's retries; 0 for non-idempotent calls. */
  maxRetries?: number;
}

/**
 * Minimal resilient HTTP client for outbound integrations (RAP §10/§12): per-call
 * timeout, bounded retries with backoff on retryable failures, correlation-id
 * propagation (`x-request-id`), and structured IntegrationError results. Built on
 * global fetch (Node 18+); no vendor SDKs in domain code.
 */
export class HttpClient {
  constructor(private readonly opts: HttpClientOptions) {}

  get configured(): boolean {
    return this.opts.baseUrl.trim().length > 0;
  }

  async request<T>(req: RequestOptions): Promise<T> {
    if (!this.configured) {
      throw new IntegrationError(this.opts.service, 'NOT_CONFIGURED', 'No base URL configured.');
    }
    const maxRetries = req.maxRetries ?? this.opts.maxRetries ?? 2;
    let attempt = 0;
    let lastError: IntegrationError | null = null;

    while (attempt <= maxRetries) {
      try {
        return await this.once<T>(req);
      } catch (error) {
        lastError = error instanceof IntegrationError ? error : new IntegrationError(this.opts.service, 'UNKNOWN', String(error));
        if (!lastError.retryable || attempt === maxRetries) break;
        await this.backoff(attempt);
        attempt += 1;
      }
    }
    throw lastError ?? new IntegrationError(this.opts.service, 'UNKNOWN', 'Request failed.');
  }

  private async once<T>(req: RequestOptions): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      req.timeoutMs ?? this.opts.timeoutMs ?? 15000,
    );
    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}/${req.path.replace(/^\/+/, '')}`;
    const correlationId = RequestContextStore.correlationId;

    // Built per attempt: a FormData body is consumed by the request that sends it.
    const form = req.multipart ? this.formData(req.multipart) : undefined;

    const headers: Record<string, string> = {
      // A multipart body must not carry a content-type here: fetch derives it,
      // boundary included, from the FormData.
      ...(form ? {} : { 'content-type': 'application/json' }),
      accept: 'application/json',
      ...(correlationId ? { 'x-request-id': correlationId } : {}),
      ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
      ...req.headers,
    };

    try {
      const response = await fetch(url, {
        method: req.method ?? 'GET',
        headers,
        signal: controller.signal,
        body: form ?? (req.body === undefined ? undefined : JSON.stringify(req.body)),
      });
      if (!response.ok) {
        throw new IntegrationError(
          this.opts.service,
          'HTTP',
          `Upstream responded ${response.status}.`,
          response.status,
        );
      }
      const text = await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    } catch (error) {
      if (error instanceof IntegrationError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new IntegrationError(this.opts.service, 'TIMEOUT', 'Request timed out.');
      }
      throw new IntegrationError(this.opts.service, 'NETWORK', 'Could not reach the service.');
    } finally {
      clearTimeout(timeout);
    }
  }

  private formData(multipart: MultipartBody): FormData {
    const form = new FormData();
    for (const [name, value] of Object.entries(multipart.fields ?? {})) {
      form.append(name, value);
    }
    for (const file of multipart.files ?? []) {
      const blob = new Blob([file.content], {
        type: file.contentType ?? 'application/octet-stream',
      });
      form.append(file.field, blob, file.fileName);
    }
    return form;
  }

  private backoff(attempt: number): Promise<void> {
    const ms = Math.min(1000 * 2 ** attempt, 4000);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
