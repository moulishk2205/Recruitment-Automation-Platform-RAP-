"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { apiClient, setSessionExpiredHandler } from "@/lib/api/client";
import { authService, type LoginRequest } from "@/lib/api/services/auth.service";
import { tokenStore } from "@/lib/auth/token-store";
import {
  fullName,
  type AuthStatus,
  type AuthUser,
  type LoginOutcome,
  type LoginResponse,
} from "@/lib/auth/types";
import { resolvePermissions, type Permission, type Role } from "@/lib/rbac/permissions";
import { isBackendConfigured } from "@/lib/config/env";
import { env } from "@/lib/config/env";
import { ROUTES } from "@/lib/config/routes";
import { getDevPreviewUser } from "@/lib/config/dev-preview";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  roles: readonly Role[];
  permissions: ReadonlySet<Permission>;
  displayName: string;
  /** Resolves to "mfa" when the account owes a second factor; no session exists until it is answered. */
  login: (payload: LoginRequest) => Promise<LoginOutcome>;
  verifyMfa: (challengeId: string, code: string) => Promise<void>;
  logout: (options?: { silent?: boolean }) => Promise<void>;
  /**
   * Development-only: establishes the local preview session so protected
   * screens can be opened without a backend. Issues no token. Returns false
   * when preview mode is unavailable, which is always the case in production.
   */
  enterDevPreview: () => boolean;
  hasPermission: (permission: Permission) => boolean;
  hasAnyPermission: (permissions: readonly Permission[]) => boolean;
  hasRole: (role: Role) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Broadcast channel name for propagating sign-out to other tabs. */
const AUTH_CHANNEL = "rap-auth";

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("initialising");
  const channelRef = useRef<BroadcastChannel | null>(null);

  const clearSession = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  /* ---------------------------------------------------------------------
   * Rehydrate on mount.
   * The access token never survives a reload (it lives in memory only), so we
   * attempt a silent refresh against the httpOnly cookie and then load /me.
   * ------------------------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;

    async function rehydrate() {
      // Development preview: satisfy the guards so protected screens can be
      // opened without a backend. No token is issued — `tokenStore` stays
      // empty, so any request the page makes still goes out unauthenticated
      // and still fails honestly. Stripped from production builds.
      const previewUser = getDevPreviewUser();
      if (previewUser) {
        if (!cancelled) {
          setUser(previewUser);
          setStatus("authenticated");
        }
        return;
      }

      // With no backend there is nothing to rehydrate from; settle immediately
      // as unauthenticated rather than hanging on "initialising".
      if (!isBackendConfigured) {
        if (!cancelled) setStatus("unauthenticated");
        return;
      }

      const refreshed = await apiClient.refreshAccessToken();
      if (cancelled) return;

      if (!refreshed) {
        setStatus("unauthenticated");
        return;
      }

      try {
        const me = await authService.me();
        if (cancelled) return;
        setUser(me);
        setStatus("authenticated");
      } catch {
        if (!cancelled) clearSession();
      }
    }

    void rehydrate();
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  /* ---------------------------------------------------------------------
   * Session expiry raised by the API client (refresh failed on a 401).
   * ------------------------------------------------------------------- */
  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearSession();
      router.replace(`${ROUTES.login}?expired=1`);
    });
    return () => setSessionExpiredHandler(null);
  }, [clearSession, router]);

  /* ---------------------------------------------------------------------
   * Cross-tab logout.
   * ------------------------------------------------------------------- */
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;

    const channel = new BroadcastChannel(AUTH_CHANNEL);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent<{ type: string }>) => {
      if (event.data?.type === "logout") {
        clearSession();
        router.replace(ROUTES.login);
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [clearSession, router]);

  /* ---------------------------------------------------------------------
   * Idle timeout — signs the user out after a period of no interaction.
   * ------------------------------------------------------------------- */
  const logout = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      try {
        if (isBackendConfigured && tokenStore.isValid()) {
          await authService.logout();
        }
      } catch {
        // A failed revoke must not trap the user in an authenticated shell.
      } finally {
        clearSession();
        if (!silent) channelRef.current?.postMessage({ type: "logout" });
        router.replace(ROUTES.login);
      }
    },
    [clearSession, router],
  );

  useEffect(() => {
    if (status !== "authenticated") return;

    const timeoutMs = env.sessionIdleTimeoutMinutes * 60 * 1000;
    let timer: ReturnType<typeof setTimeout>;

    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void logout(), timeoutMs);
    };

    const events: readonly (keyof WindowEventMap)[] = [
      "mousemove",
      "keydown",
      "click",
      "scroll",
      "touchstart",
    ];
    for (const event of events) window.addEventListener(event, reset, { passive: true });
    reset();

    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, reset);
    };
  }, [status, logout]);

  /** Opens the session from a response that carries tokens. */
  const openSession = useCallback((result: LoginResponse) => {
    if (!result.tokens) {
      throw new Error("The sign-in response carried no session.");
    }
    tokenStore.set(result.tokens.accessToken, result.tokens.expiresIn);
    setUser(result.user);
    setStatus("authenticated");
  }, []);

  const login = useCallback(
    async (payload: LoginRequest): Promise<LoginOutcome> => {
      const result = await authService.login(payload);
      if (result.mfaRequired && result.mfaChallengeId) {
        return { kind: "mfa", challengeId: result.mfaChallengeId, email: result.user.email };
      }
      openSession(result);
      return { kind: "session" };
    },
    [openSession],
  );

  const verifyMfa = useCallback(
    async (challengeId: string, code: string) => {
      openSession(await authService.verifyMfa({ challengeId, code }));
    },
    [openSession],
  );

  /**
   * Enter the local preview session.
   *
   * Note what is deliberately absent: no call to `tokenStore.set`. The session
   * exists only as React state to satisfy route guards, so every request the
   * app makes still goes out unauthenticated and still fails honestly.
   */
  const enterDevPreview = useCallback(() => {
    const previewUser = getDevPreviewUser();
    if (!previewUser) return false;

    setUser(previewUser);
    setStatus("authenticated");
    return true;
  }, []);

  const permissions = useMemo(
    () => resolvePermissions(user?.roles ?? [], user?.permissions),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      roles: user?.roles ?? [],
      permissions,
      displayName: user ? fullName(user) : "",
      login,
      verifyMfa,
      logout,
      enterDevPreview,
      hasPermission: (permission) => permissions.has(permission),
      hasAnyPermission: (required) => required.some((p) => permissions.has(p)),
      hasRole: (role) => (user?.roles ?? []).includes(role),
    }),
    [status, user, permissions, login, verifyMfa, logout, enterDevPreview],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an <AuthProvider>.");
  }
  return context;
}

/** Convenience hook for permission checks in components. */
export function usePermissions() {
  const { permissions, hasPermission, hasAnyPermission } = useAuth();
  return { permissions, hasPermission, hasAnyPermission };
}
