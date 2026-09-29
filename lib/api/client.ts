import { env, isBackendConfigured } from "@/lib/config/env";
import { tokenStore } from "@/lib/auth/token-store";
import {
  ApiError,
  ServiceUnavailableError,
  kindFromStatus,
  type FieldIssue,
} from "@/lib/api/errors";

/**
 * Typed HTTP client for the NestJS backend.
 *
 * Responsibilities:
 *  - attach the bearer token and send the refresh cookie
 *  - refresh a stale access token exactly once, even under concurrent 401s
 *  - normalise every failure into an `ApiError`
 *
 * Until `NEXT_PUBLIC_API_BASE_URL` is set, every call short-circuits to a
 * `ServiceUnavailableError` so screens render their pending state instead of
 * firing requests at nothing.
 */

export interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** Query parameters; `undefined` and `null` entries are dropped. */
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Skip the Authorization header and refresh handling (used by auth routes). */
  anonymous?: boolean;
  timeoutMs?: number;
}

/** Shape NestJS exception filters conventionally return. */
interface BackendErrorBody {
  message?: string | string[];
  error?: string;
  code?: string;
  statusCode?: number;
  traceId?: string;
  errors?: Array<{ field?: string; property?: string; message?: string; constraints?: unknown }>;
}

/**
 * Guards concurrent refreshes. Without this, five parallel 401s would trigger
 * five refresh calls and four of them would fail against a rotating refresh
 * token, logging the user out mid-session.
 */
let refreshInFlight: Promise<boolean> | null = null;

/** Set by the auth layer; avoids a circular import between client and service. */
let onSessionExpired: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const base = env.apiBaseUrl.replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${base}${suffix}`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      // Drop empty values entirely rather than sending `?status=`.
      // "No filter selected" is represented as an empty string in the UI, but an
      // empty query parameter is a *present* value to the backend: NestJS's
      // ValidationPipe evaluates it against @IsEnum and rejects the request with
      // a 400. Omitting the key is what actually means "unfiltered".
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function parseErrorBody(response: Response): Promise<BackendErrorBody> {
  try {
    return (await response.json()) as BackendErrorBody;
  } catch {
    return {};
  }
}

function toIssues(body: BackendErrorBody): FieldIssue[] | undefined {
  if (!Array.isArray(body.errors)) return undefined;
  const issues = body.errors
    .map((entry) => {
      const field = entry.field ?? entry.property;
      const message =
        entry.message ??
        (entry.constraints && typeof entry.constraints === "object"
          ? Object.values(entry.constraints as Record<string, string>)[0]
          : undefined);
      return field && message ? { field, message } : null;
    })
    .filter((x): x is FieldIssue => x !== null);
  return issues.length > 0 ? issues : undefined;
}

function messageFrom(body: BackendErrorBody, fallback: string): string {
  if (Array.isArray(body.message)) return body.message[0] ?? fallback;
  return body.message ?? body.error ?? fallback;
}

/**
 * Exchange the httpOnly refresh cookie for a fresh access token.
 * Returns true when the session was renewed.
 */
async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(buildUrl("/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) return false;

      const data = (await response.json()) as { accessToken?: string; expiresIn?: number };
      if (!data.accessToken || !data.expiresIn) return false;

      tokenStore.set(data.accessToken, data.expiresIn);
      return true;
    } catch {
      return false;
    } finally {
      // Cleared in a microtask so callers awaiting this promise all observe
      // the same result before a new refresh can start.
      queueMicrotask(() => {
        refreshInFlight = null;
      });
    }
  })();

  return refreshInFlight;
}

async function executeRequest<T>(
  path: string,
  options: RequestOptions,
  isRetry: boolean,
): Promise<T> {
  const {
    body,
    query,
    anonymous = false,
    timeoutMs = env.apiTimeoutMs,
    headers,
    ...init
  } = options;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const requestHeaders = new Headers(headers);
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders.set("Content-Type", "application/json");
  }
  requestHeaders.set("Accept", "application/json");

  if (!anonymous) {
    // Refresh proactively when the token is about to expire, so the request
    // itself doesn't have to fail first.
    if (tokenStore.needsRefresh(env.tokenRefreshLeewaySeconds)) {
      await refreshAccessToken();
    }
    const token = tokenStore.get();
    if (token) requestHeaders.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      ...init,
      headers: requestHeaders,
      // Always send cookies so the refresh token travels with the request.
      credentials: "include",
      signal: controller.signal,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch (cause) {
    clearTimeout(timeout);
    if (cause instanceof DOMException && cause.name === "AbortError") {
      throw new ApiError("timeout", `Request to ${path} timed out.`, { cause });
    }
    throw new ApiError("network", `Could not reach the server.`, { cause });
  } finally {
    clearTimeout(timeout);
  }

  // A 401 on a non-auth call means the access token was rejected. Try exactly
  // one refresh-and-replay before declaring the session dead.
  if (response.status === 401 && !anonymous && !isRetry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return executeRequest<T>(path, options, true);
    }
    tokenStore.clear();
    onSessionExpired?.();
    throw new ApiError("unauthorized", "Your session has expired.", { status: 401 });
  }

  if (!response.ok) {
    const errorBody = await parseErrorBody(response);
    throw new ApiError(
      kindFromStatus(response.status),
      messageFrom(errorBody, `Request failed with status ${response.status}.`),
      {
        status: response.status,
        code: errorBody.code,
        issues: toIssues(errorBody),
        traceId: errorBody.traceId,
      },
    );
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  if (!text) return undefined as T;

  try {
    return JSON.parse(text) as T;
  } catch (cause) {
    throw new ApiError("unknown", "The server returned a malformed response.", { cause });
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!isBackendConfigured) {
    throw new ServiceUnavailableError(`${options.method ?? "GET"} ${path}`);
  }
  return executeRequest<T>(path, options, false);
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "GET" }),

  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "POST", body }),

  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "PUT", body }),

  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "PATCH", body }),

  delete: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "DELETE" }),

  refreshAccessToken,
};
