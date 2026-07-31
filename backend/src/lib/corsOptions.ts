import type { CorsOptions } from "cors";
import { env } from "../config/env";

/**
 * Explicit allow-list of trusted frontend origins. No reflection of the
 * caller's Origin header, no wildcard: Access-Control-Allow-Origin is only
 * ever echoed back for an origin present in this set, and only that literal
 * value — never combined with a permissive default. Supports more than one
 * trusted origin (e.g. a staging domain alongside production) via the
 * optional comma-separated CORS_ALLOWED_ORIGINS env var, on top of the
 * always-included CLIENT_ORIGIN / APP_URL.
 */
function buildAllowList(): Set<string> {
  const list = [
    env.clientOrigin,
    env.appUrl,
    ...(process.env.CORS_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  ]
    .filter(Boolean)
    .map((o) => o.replace(/\/$/, ""));
  return new Set(list);
}

const allowList = buildAllowList();

export function isAllowedCorsOrigin(origin: string): boolean {
  return allowList.has(origin.replace(/\/$/, ""));
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // No Origin header means this isn't a browser CORS request (curl,
    // server-to-server calls, the payment gateway webhook) — the
    // Access-Control-* response headers this option controls are meaningless
    // to non-browser callers, so there is nothing to allow-list here.
    if (!origin) return callback(null, true);
    if (isAllowedCorsOrigin(origin)) return callback(null, true);
    return callback(new Error(`Origin "${origin}" is not on the CORS allow-list`));
  },
  credentials: true,
};
