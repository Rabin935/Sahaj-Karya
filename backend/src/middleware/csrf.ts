import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Gateway callbacks are HMAC-signed server-to-server calls — no browser, no Origin header. */
const EXEMPT_PREFIXES = ["/api/webhooks"];

function buildOriginAllowList(): Set<string> {
  const list = [
    env.clientOrigin,
    env.appUrl,
    ...(process.env.CSRF_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  ].map((o) => o.replace(/\/$/, ""));
  return new Set(list);
}

const allowList = buildOriginAllowList();

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Defense-in-depth CSRF control for browser-mediated state-changing requests.
 *
 * Every mutating route in this API already requires an `Authorization: Bearer`
 * access token (see requireAuth) that lives only in JS memory on the frontend
 * origin — a cross-site page cannot read it or attach it, so it cannot forge
 * these requests today. The one credential a browser attaches automatically
 * to any request is the httpOnly `refresh_token` cookie, which is already
 * `SameSite=Strict` (see auth.service.ts:refreshCookieOptions) and therefore
 * already withheld from cross-site requests by the browser itself.
 *
 * This middleware is a second, independent layer on top of both of those:
 * for every state-changing request it requires the Origin (falling back to
 * Referer) to match a known first-party origin. It exists for the failure
 * modes neither of the above covers on its own — a proxy/CDN that strips the
 * SameSite attribute, an older browser that ignores it, or a future route
 * that reintroduces cookie-only auth without realizing the CSRF implication.
 */
export function enforceCsrfOrigin(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }
  if (EXEMPT_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return next();
  }

  const origin = originOf(req.headers.origin) ?? originOf(req.headers.referer);

  if (!origin || !allowList.has(origin)) {
    return res.status(403).json({ error: "Cross-origin request blocked" });
  }

  return next();
}
