import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

/**
 * Normalises empty-string query parameters to "absent".
 *
 * The frontend sends unselected dropdown filters as empty strings
 * (`?status=&source=`). class-validator's `@IsOptional()` only skips `null` /
 * `undefined`, so an `@IsEnum()` filter would reject `""` and the global
 * ValidationPipe returns 400 — which previously broke every list page
 * (requirements, candidates, interviews, …). Stripping empty-string query keys
 * here makes those filters behave as "not provided". Applied before validation.
 */
@Injectable()
export class EmptyQueryMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const query = req.query as Record<string, unknown>;
    for (const key of Object.keys(query)) {
      const value = query[key];
      if (value === '') {
        delete query[key];
      } else if (Array.isArray(value)) {
        const filtered = value.filter((v) => v !== '');
        if (filtered.length === 0) delete query[key];
        else query[key] = filtered;
      }
    }
    next();
  }
}
