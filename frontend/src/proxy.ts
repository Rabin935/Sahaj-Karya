import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Per-request CSP with a fresh nonce. Fed to the root layout via `x-nonce` so
 * Next.js can stamp its own framework scripts/styles and the next-themes
 * bootstrap script with the same value — everything else inline is refused.
 * `strict-dynamic` lets those nonce'd scripts load their own children without
 * widening the allow-list to a fixed origin list.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  // Same-hostname resolution as lib/api/client.ts: matches whatever host the
  // browser actually used (localhost, a LAN IP, a VM host-only address) so the
  // CSP connect-src allows exactly the origin the client will call.
  const requestHostname = (request.headers.get("host") ?? "localhost:3000").split(":")[0];
  const apiPort = process.env.NEXT_PUBLIC_API_PORT ?? "4000";
  const apiOrigin = (process.env.NEXT_PUBLIC_API_URL ?? `http://${requestHostname}:${apiPort}`).trim();
  const wsOrigin = apiOrigin.replace(/^http/, "ws");

  const cspHeader = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""};
    style-src 'self' 'nonce-${nonce}';
    img-src 'self' blob: data: https://res.cloudinary.com;
    font-src 'self';
    connect-src 'self' ${apiOrigin} ${wsOrigin};
    frame-src https://challenges.cloudflare.com;
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';${isDev ? "" : "\n    upgrade-insecure-requests;"}
  `;
  const contentSecurityPolicyHeaderValue = cspHeader.replace(/\s{2,}/g, " ").trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", contentSecurityPolicyHeaderValue);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", contentSecurityPolicyHeaderValue);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
