import { Injectable, LoggerService, Scope } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import { RequestContextStore } from '@rap/shared';
import { redact } from './redaction';

type Level = 'error' | 'warn' | 'log' | 'debug' | 'verbose';

const LEVEL_WEIGHT: Record<Level, number> = {
  error: 0,
  warn: 1,
  log: 2,
  debug: 3,
  verbose: 4,
};

/**
 * Structured application logger.
 *
 * - Emits JSON in production (LOG_FORMAT=json) for aggregation, pretty lines in
 *   development.
 * - Automatically attaches the ambient correlation id (RequestContextStore).
 * - Redacts sensitive fields from any metadata object.
 *
 * Implements Nest's LoggerService so it can back `app.useLogger()`.
 */
@Injectable({ scope: Scope.DEFAULT })
export class RapLogger implements LoggerService {
  private readonly threshold: number;
  private readonly json: boolean;

  constructor(private readonly config: AppConfigService) {
    const level = (this.config.app.logLevel as Level) ?? 'log';
    this.threshold = LEVEL_WEIGHT[level] ?? LEVEL_WEIGHT.log;
    this.json = this.config.app.logFormat === 'json';
  }

  log(message: unknown, context?: string, meta?: unknown): void {
    this.write('log', message, context, meta);
  }

  error(message: unknown, stackOrContext?: string, context?: string, meta?: unknown): void {
    // Nest calls error(message, stack, context). Preserve stack under meta.
    this.write('error', message, context ?? stackOrContext, meta, stackOrContext);
  }

  warn(message: unknown, context?: string, meta?: unknown): void {
    this.write('warn', message, context, meta);
  }

  debug(message: unknown, context?: string, meta?: unknown): void {
    this.write('debug', message, context, meta);
  }

  verbose(message: unknown, context?: string, meta?: unknown): void {
    this.write('verbose', message, context, meta);
  }

  private write(
    level: Level,
    message: unknown,
    context?: string,
    meta?: unknown,
    stack?: string,
  ): void {
    if (LEVEL_WEIGHT[level] > this.threshold) return;

    const correlationId = RequestContextStore.correlationId;
    const timestamp = new Date().toISOString();
    const safeMeta = meta === undefined ? undefined : redact(meta);

    if (this.json) {
      const record: Record<string, unknown> = {
        timestamp,
        level,
        context,
        correlationId,
        message: typeof message === 'string' ? message : redact(message),
      };
      if (safeMeta !== undefined) record.meta = safeMeta;
      if (stack && level === 'error') record.stack = stack;
      this.sink(level, JSON.stringify(record));
      return;
    }

    const cid = correlationId ? ` [${correlationId.slice(0, 8)}]` : '';
    const ctx = context ? ` [${context}]` : '';
    const text = typeof message === 'string' ? message : JSON.stringify(redact(message));
    let line = `${timestamp} ${level.toUpperCase().padEnd(7)}${cid}${ctx} ${text}`;
    if (safeMeta !== undefined) line += ` ${JSON.stringify(safeMeta)}`;
    if (stack && level === 'error') line += `\n${stack}`;
    this.sink(level, line);
  }

  private sink(level: Level, line: string): void {
    if (level === 'error') process.stderr.write(line + '\n');
    else process.stdout.write(line + '\n');
  }
}
