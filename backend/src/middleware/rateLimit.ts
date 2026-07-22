import { Request, Response, NextFunction } from "express";
import { kvStore } from "../lib/kvStore";

/**
 * Generic sliding-window-ish counter rate limiter backed by the KV store
 * (Redis in production, in-memory fallback in dev). Used for the login
 * endpoint per the security spec: rate-limited per IP and per account.
 */
export function rateLimit(options: { keyPrefix: string; max: number; windowSeconds: number; keyFn: (req: Request) => string }) {
  const { keyPrefix, max, windowSeconds, keyFn } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `ratelimit:${keyPrefix}:${keyFn(req)}`;
    const count = await kvStore.incr(key, windowSeconds);

    if (count > max) {
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }
    return next();
  };
}

export const loginRateLimitByIp = rateLimit({
  keyPrefix: "login-ip",
  max: 20,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});

export const loginRateLimitByAccount = rateLimit({
  keyPrefix: "login-account",
  max: 10,
  windowSeconds: 15 * 60,
  keyFn: (req) => String(req.body?.email ?? "unknown").toLowerCase(),
});
