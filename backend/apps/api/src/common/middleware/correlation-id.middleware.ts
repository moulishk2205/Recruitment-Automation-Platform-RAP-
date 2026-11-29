import { Injectable, NestMiddleware } from '@nestjs/common';
import { generateId, RequestContext, RequestContextStore } from '@rap/shared';
import { NextFunction, Request, Response } from 'express';

export const CORRELATION_HEADER = 'x-request-id';

/**
 * Seeds the ambient RequestContext for every request and echoes the correlation
 * id back to the client via `x-request-id`. A client-supplied id is honoured
 * (for cross-service tracing); otherwise a fresh UUID is generated. All logs,
 * audit records, and outbound integration calls read this id.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header(CORRELATION_HEADER);
    const correlationId = incoming && incoming.trim().length > 0 ? incoming : generateId();

    res.setHeader(CORRELATION_HEADER, correlationId);

    const context: RequestContext = {
      correlationId,
      ip: req.ip,
    };

    RequestContextStore.run(context, () => next());
  }
}
