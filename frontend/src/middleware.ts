import { NextResponse, type NextRequest } from "next/server";

import { isPublicRoute, ROUTES } from "@/lib/config/routes";
import { isDevPreviewEnabled } from "@/lib/config/dev-preview";

/**
 * Edge route protection.
 *
 * Runs before a protected page is served and performs the cheap check only:
 * "is there a refresh-token cookie at all?". It deliberately does not verify
 * the token — the signing key belongs to the backend, and re-implementing
 * verification here would duplicate authority and drift. Real enforcement is
 * the backend rejecting unauthorised API calls; `RouteGuard` handles the
 * client-side session lifecycle.
 *
 * Name matches the cookie set by the NestJS auth module.
 */
const REFRESH_COOKIE = "rap_rt";

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Development preview: let every route through untouched so protected
  // screens can be opened directly, and so the sign-in screen itself stays
  // reachable for work on it. Folded away in production builds.
  if (isDevPreviewEnabled) {
    return NextResponse.next();
  }

  const hasSessionCookie = request.cookies.has(REFRESH_COOKIE);

  /*
   * A stale cookie must not trap the user.
   *
   * The cookie is httpOnly, so the client cannot delete it when a refresh
   * fails (backend restarted, key rotated, session revoked). Without this
   * escape hatch the result is a redirect loop and a blank screen:
   * middleware sends /login -> dashboard, RouteGuard fails to refresh and
   * sends dashboard -> /login, forever. `?expired=1` is set by RouteGuard
   * after a failed refresh and lets the sign-in page through exactly once.
   */
  const sessionExpired = request.nextUrl.searchParams.get("expired") === "1";

  // Signed-in users have no reason to see the login screen.
  if (isPublicRoute(pathname) && hasSessionCookie && !sessionExpired) {
    return NextResponse.redirect(new URL(ROUTES.recruiter.dashboard, request.url));
  }

  if (!isPublicRoute(pathname) && !hasSessionCookie) {
    const loginUrl = new URL(ROUTES.login, request.url);
    // Preserve the destination so the user lands where they intended.
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", `${pathname}${search}`);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Everything except Next internals and static assets:
     *  _next/static, _next/image, favicon, and files with an extension.
     */
    "/((?!api/v1|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
