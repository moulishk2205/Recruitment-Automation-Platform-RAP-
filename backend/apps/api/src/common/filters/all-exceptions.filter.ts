import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AppException, ErrorCode, FieldIssue, RequestContextStore } from '@rap/shared';
import { RapLogger } from '@rap/logger';
import { Request, Response } from 'express';

/**
 * Error body the frontend parses (lib/api/errors.ts + client.ts):
 *   { statusCode, code, message, error, traceId, errors:[{field,message,constraints}] }
 * `message` is a single human string; `errors` carries per-field detail.
 */
interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  error: string;
  traceId?: string;
  errors?: FieldIssue[];
}

/** Catches everything and renders the frontend-compatible error envelope. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: RapLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const traceId = RequestContextStore.correlationId;

    const body = this.toErrorBody(exception, traceId);

    // 5xx are logged with stack; 4xx are expected and logged at debug.
    if (body.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} -> ${body.statusCode} ${body.code}`,
        exception instanceof Error ? exception.stack : undefined,
        'ExceptionFilter',
        { code: body.code },
      );
    } else {
      this.logger.debug(
        `${request.method} ${request.url} -> ${body.statusCode} ${body.code}: ${body.message}`,
        'ExceptionFilter',
      );
    }

    response.status(body.statusCode).json(body);
  }

  private toErrorBody(exception: unknown, traceId?: string): ErrorBody {
    // 1) Our typed application exceptions (richest).
    if (exception instanceof AppException) {
      const status = exception.getStatus();
      return {
        statusCode: status,
        code: exception.code,
        message: exception.message,
        error: HttpStatus[status] ?? 'Error',
        traceId,
        errors: exception.details.length > 0 ? exception.details : undefined,
      };
    }

    // 2) Rate limiting.
    if (exception instanceof ThrottlerException) {
      return {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: ErrorCode.RATE_LIMITED,
        message: 'Too many requests. Please slow down.',
        error: 'Too Many Requests',
        traceId,
      };
    }

    // 3) Any other Nest HttpException (incl. ValidationPipe output).
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      return {
        statusCode: status,
        code: this.codeFromPayload(payload, status),
        message: this.messageFromPayload(payload, exception.message),
        error: HttpStatus[status] ?? 'Error',
        traceId,
        errors: this.issuesFromPayload(payload),
      };
    }

    // 4) Unknown — never leak internals.
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
      error: 'Internal Server Error',
      traceId,
    };
  }

  private codeFromPayload(payload: string | object, status: number): string {
    if (typeof payload === 'object' && payload !== null && 'code' in payload) {
      const code = (payload as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
    return this.defaultCodeForStatus(status);
  }

  private messageFromPayload(payload: string | object, fallback: string): string {
    if (typeof payload === 'string') return payload;
    if (typeof payload === 'object' && payload !== null && 'message' in payload) {
      const message = (payload as { message?: unknown }).message;
      if (Array.isArray(message)) return message[0] ?? fallback;
      if (typeof message === 'string') return message;
    }
    return fallback;
  }

  private issuesFromPayload(payload: string | object): FieldIssue[] | undefined {
    if (typeof payload === 'object' && payload !== null && 'errors' in payload) {
      const errors = (payload as { errors?: unknown }).errors;
      if (Array.isArray(errors)) return errors as FieldIssue[];
    }
    return undefined;
  }

  private defaultCodeForStatus(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return ErrorCode.VALIDATION_FAILED;
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ErrorCode.CONFLICT;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCode.RATE_LIMITED;
      case HttpStatus.NOT_IMPLEMENTED:
        return ErrorCode.NOT_IMPLEMENTED;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCode.SERVICE_UNAVAILABLE;
      default:
        return status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.VALIDATION_FAILED;
    }
  }
}
