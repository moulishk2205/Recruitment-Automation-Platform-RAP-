import { AsyncLocalStorage } from 'node:async_hooks';

/** Per-request ambient data propagated without threading it through signatures. */
export interface RequestContext {
  /** Correlation id echoed to clients (`x-request-id`) and attached to logs. */
  correlationId: string;
  /** Authenticated user id, when the request is authenticated. */
  userId?: string;
  /** Roles of the authenticated user. */
  roles?: string[];
  /** Client IP, for audit records. */
  ip?: string;
}

/**
 * Ambient request context backed by AsyncLocalStorage.
 *
 * A middleware seeds the store at the start of each request; loggers, audit
 * emitters, and outbound integration clients read the correlation id from here
 * so it flows end-to-end without being passed explicitly.
 */
export class RequestContextStore {
  private static readonly als = new AsyncLocalStorage<RequestContext>();

  static run<T>(context: RequestContext, callback: () => T): T {
    return RequestContextStore.als.run(context, callback);
  }

  static get(): RequestContext | undefined {
    return RequestContextStore.als.getStore();
  }

  static get correlationId(): string | undefined {
    return RequestContextStore.als.getStore()?.correlationId;
  }

  static set<K extends keyof RequestContext>(key: K, value: RequestContext[K]): void {
    const store = RequestContextStore.als.getStore();
    if (store) store[key] = value;
  }
}
