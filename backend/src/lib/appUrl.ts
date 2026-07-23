import { env } from "../config/env";

/**
 * Absolute URLs for emails / redirects must come from the configured APP_URL,
 * never from Host, X-Forwarded-Host, Origin, or Referer (Host-header attacks).
 */
export function getAppOrigin(): string {
  return env.appUrl;
}

export function buildAppUrl(pathname: string, query?: Record<string, string>): string {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const url = new URL(path, `${env.appUrl}/`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

export function buildPasswordResetLink(token: string): string {
  return buildAppUrl("/reset-password", { token });
}

export function buildInviteLink(token: string): string {
  return buildAppUrl("/accept-invite", { token });
}

/**
 * VULNERABLE helper kept only for the lab demo harness / comparison docs.
 * Production password-reset code must never call this.
 */
export function buildPasswordResetLinkFromHostHeader(opts: {
  hostHeader?: string;
  forwardedHost?: string;
  proto?: string;
  token: string;
}): string {
  const host = (opts.forwardedHost || opts.hostHeader || "localhost").split(",")[0].trim();
  const proto = opts.proto || "http";
  return `${proto}://${host}/reset-password?token=${encodeURIComponent(opts.token)}`;
}
