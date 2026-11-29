/**
 * In-memory access-token store.
 *
 * Deliberately NOT localStorage or sessionStorage: anything readable by
 * JavaScript is readable by injected script. The access token lives only in
 * this module's closure for the lifetime of the tab, and the refresh token
 * lives in an httpOnly cookie the browser attaches automatically. A page
 * reload therefore starts with no access token and silently re-mints one from
 * the cookie.
 */

interface StoredToken {
  value: string;
  /** Epoch milliseconds at which the token stops being valid. */
  expiresAt: number;
}

let token: StoredToken | null = null;

/** Notified whenever the token is set or cleared, so the UI can react. */
type Listener = (hasToken: boolean) => void;
const listeners = new Set<Listener>();

function emit(): void {
  const hasToken = token !== null;
  for (const listener of listeners) listener(hasToken);
}

export const tokenStore = {
  get(): string | null {
    return token?.value ?? null;
  },

  set(accessToken: string, expiresInSeconds: number): void {
    token = {
      value: accessToken,
      expiresAt: Date.now() + expiresInSeconds * 1000,
    };
    emit();
  },

  clear(): void {
    token = null;
    emit();
  },

  /** True when a token exists and has not passed its expiry. */
  isValid(): boolean {
    return token !== null && Date.now() < token.expiresAt;
  },

  /**
   * True when the token is absent, expired, or within `leewaySeconds` of
   * expiring — i.e. a refresh should happen before the next request.
   */
  needsRefresh(leewaySeconds: number): boolean {
    if (token === null) return true;
    return Date.now() >= token.expiresAt - leewaySeconds * 1000;
  },

  expiresAt(): number | null {
    return token?.expiresAt ?? null;
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
