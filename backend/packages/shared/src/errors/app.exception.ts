import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes';

/** A single field-level validation issue, matching the frontend's parser. */
export interface FieldIssue {
  field: string;
  message: string;
  constraints?: Record<string, string>;
}

export interface AppExceptionOptions {
  status?: HttpStatus;
  details?: FieldIssue[];
  cause?: unknown;
}

/**
 * Base application exception.
 *
 * Carries a stable `code` plus optional field-level `details`. The global
 * exception filter renders it into the flat error body the frontend expects:
 * `{ statusCode, code, message, error, traceId, errors }`.
 */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly details: FieldIssue[];

  constructor(code: ErrorCode, message: string, options: AppExceptionOptions = {}) {
    const status = options.status ?? HttpStatus.BAD_REQUEST;
    super({ code, message }, status, { cause: options.cause });
    this.code = code;
    this.details = options.details ?? [];
  }
}

/* ------------------------------------------------------------------ */
/* Convenience subclasses — thin, readable throw sites in domain code. */
/* ------------------------------------------------------------------ */

export class ResourceNotFoundException extends AppException {
  constructor(resource: string, id?: string) {
    super(
      ErrorCode.NOT_FOUND,
      id ? `${resource} '${id}' was not found.` : `${resource} was not found.`,
      { status: HttpStatus.NOT_FOUND },
    );
  }
}

export class ConflictException extends AppException {
  constructor(message: string, code: ErrorCode = ErrorCode.CONFLICT) {
    super(code, message, { status: HttpStatus.CONFLICT });
  }
}

export class ForbiddenActionException extends AppException {
  constructor(message = 'You do not have permission to perform this action.') {
    super(ErrorCode.FORBIDDEN, message, { status: HttpStatus.FORBIDDEN });
  }
}

export class BusinessRuleViolationException extends AppException {
  constructor(
    message: string,
    code: ErrorCode = ErrorCode.BUSINESS_RULE_VIOLATION,
    details: FieldIssue[] = [],
  ) {
    super(code, message, { status: HttpStatus.UNPROCESSABLE_ENTITY, details });
  }
}

export class InvalidStateTransitionException extends AppException {
  constructor(entity: string, from: string, to: string) {
    super(
      ErrorCode.INVALID_STATE_TRANSITION,
      `Illegal ${entity} transition: ${from} → ${to}.`,
      { status: HttpStatus.CONFLICT },
    );
  }
}

export class ComplianceFailedException extends AppException {
  constructor(message: string, details: FieldIssue[] = []) {
    super(ErrorCode.SUBMISSION_COMPLIANCE_FAILED, message, {
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      details,
    });
  }
}
