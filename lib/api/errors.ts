/**
 * Normalised API error taxonomy.
 *
 * Every failure surfaced by the service layer is one of these types, so UI
 * components can branch on error *kind* rather than parsing messages or status
 * codes. This is what lets each screen distinguish "you can't see this",
 * "nothing here yet", and "the backend isn't wired up" without any mock data.
 */

export type ApiErrorKind =
  | "not_implemented"
  | "service_unavailable"
  | "network"
  | "timeout"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "server"
  | "unknown";

export interface FieldIssue {
  readonly field: string;
  readonly message: string;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  /** Backend error code, e.g. "REQUIREMENT_ALREADY_CLOSED". */
  readonly code?: string;
  /** Per-field messages for form-level display. */
  readonly issues?: readonly FieldIssue[];
  /** Correlation id from the backend, for support tickets. */
  readonly traceId?: string;

  constructor(
    kind: ApiErrorKind,
    message: string,
    options: {
      status?: number;
      code?: string;
      issues?: readonly FieldIssue[];
      traceId?: string;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "ApiError";
    this.kind = kind;
    this.status = options.status;
    this.code = options.code;
    this.issues = options.issues;
    this.traceId = options.traceId;
  }

  /** True when retrying the same request could plausibly succeed. */
  get isRetryable(): boolean {
    return (
      this.kind === "network" ||
      this.kind === "timeout" ||
      this.kind === "server" ||
      this.kind === "rate_limited"
    );
  }
}

/**
 * Thrown by service methods whose backend endpoint does not exist yet.
 *
 * This is deliberate scaffolding, not a stub to delete later: when the NestJS
 * route lands, only the method body changes — the call sites, types, and the
 * UI states around them stay exactly as they are.
 */
export class NotImplementedError extends ApiError {
  constructor(operation: string) {
    super("not_implemented", `"${operation}" is not available yet — backend endpoint pending.`, {
      code: "NOT_IMPLEMENTED",
    });
    this.name = "NotImplementedError";
  }
}

/** Thrown when no API base URL is configured at all. */
export class ServiceUnavailableError extends ApiError {
  constructor(operation: string) {
    super(
      "service_unavailable",
      `"${operation}" cannot run because no backend is configured (NEXT_PUBLIC_API_BASE_URL is empty).`,
      { code: "SERVICE_UNAVAILABLE" },
    );
    this.name = "ServiceUnavailableError";
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNotImplemented(error: unknown): boolean {
  return isApiError(error) && error.kind === "not_implemented";
}

export function isServiceUnavailable(error: unknown): boolean {
  return isApiError(error) && error.kind === "service_unavailable";
}

/** True when the failure means "the backend simply isn't there yet". */
export function isBackendPending(error: unknown): boolean {
  return isNotImplemented(error) || isServiceUnavailable(error);
}

/** Map an HTTP status onto an error kind. */
export function kindFromStatus(status: number): ApiErrorKind {
  switch (status) {
    case 400:
    case 422:
      return "validation";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 429:
      return "rate_limited";
    case 501:
      return "not_implemented";
    case 503:
      return "service_unavailable";
    default:
      if (status >= 500) return "server";
      return "unknown";
  }
}

/** A short, user-facing sentence for any error. Never leaks stack details. */
export function toUserMessage(error: unknown): string {
  if (!isApiError(error)) {
    return "Something went wrong. Please try again.";
  }

  switch (error.kind) {
    case "not_implemented":
    case "service_unavailable":
      return "This feature is not connected to the backend yet.";
    case "network":
      return "Can't reach the server. Check your connection and try again.";
    case "timeout":
      return "The request took too long. Please try again.";
    case "unauthorized":
      return "Your session has expired. Please sign in again.";
    case "forbidden":
      return "You don't have permission to do this.";
    case "not_found":
      return "We couldn't find what you were looking for.";
    case "validation":
      return error.message || "Please check the highlighted fields.";
    case "conflict":
      return error.message || "This conflicts with the current state. Refresh and try again.";
    case "rate_limited":
      return "Too many requests. Please wait a moment and try again.";
    case "server":
      return "The server ran into a problem. Our team has been notified.";
    default:
      return "Something went wrong. Please try again.";
  }
}

/**
 * The heading that sits above `toUserMessage`.
 *
 * Error surfaces previously hard-coded "Something went wrong" for every one of
 * the twelve kinds below, so a dropped connection and a permissions refusal —
 * two problems with completely different fixes, one of which is not a fault at
 * all — announced themselves identically. The taxonomy already knew the
 * difference; only the heading was throwing that away.
 *
 * These read as a statement of what happened, not an apology. A recruiter
 * scanning a failed panel needs to know in one line whether to retry, sign in
 * again, or go and ask someone for access.
 */
export function toErrorTitle(error: unknown): string {
  if (!isApiError(error)) return "Something went wrong";

  switch (error.kind) {
    case "not_implemented":
    case "service_unavailable":
      return "Not connected yet";
    case "network":
      return "No connection";
    case "timeout":
      return "Request timed out";
    case "unauthorized":
      return "Session expired";
    case "forbidden":
      return "You don't have access";
    case "not_found":
      return "Not found";
    case "validation":
      return "Check the details";
    case "conflict":
      return "This has changed";
    case "rate_limited":
      return "Too many requests";
    case "server":
      return "Server problem";
    default:
      return "Something went wrong";
  }
}
