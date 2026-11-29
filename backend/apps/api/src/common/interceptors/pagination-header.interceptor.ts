import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { PaginatedResult, totalPages } from '@rap/shared';
import { Response } from 'express';
import { map, Observable } from 'rxjs';

function isPaginatedResult<T>(value: unknown): value is PaginatedResult<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    Array.isArray((value as PaginatedResult<T>).items) &&
    'total' in value &&
    'page' in value &&
    'pageSize' in value
  );
}

/**
 * Bridges the internal PaginatedResult envelope to the wire contract the
 * frontend expects: a BARE ARRAY body, with pagination metadata in response
 * headers. Handlers return `PaginatedResult<T>`; clients receive `T[]` plus
 * X-Total-Count / X-Page / X-Page-Size / X-Total-Pages.
 */
@Injectable()
export class PaginationHeaderInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(
      map((body) => {
        if (isPaginatedResult(body)) {
          response.setHeader('X-Total-Count', String(body.total));
          response.setHeader('X-Page', String(body.page));
          response.setHeader('X-Page-Size', String(body.pageSize));
          response.setHeader('X-Total-Pages', String(totalPages(body.total, body.pageSize)));
          response.setHeader(
            'Access-Control-Expose-Headers',
            'X-Total-Count, X-Page, X-Page-Size, X-Total-Pages, X-Request-Id',
          );
          return body.items;
        }
        return body;
      }),
    );
  }
}
