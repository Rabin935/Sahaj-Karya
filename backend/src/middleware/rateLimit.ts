import { Request, Response, NextFunction } from "express";
import { kvStore } from "../lib/kvStore";

/**
 * Generic sliding-window-ish counter rate limiter backed by the KV store
 * (Redis in production, in-memory fallback in dev). Used for the login
 * endpoint per the security spec: rate-limited per IP and per account.
 *
 * AUDIT (credential stuffing / CWE-307): per-IP (20/15m) and per-account
 * (10/15m) ceilings plus the 10-attempt lockout in auth.service stop *concentrated*
 * brute force from one IP or against one mailbox. They do **not** stop
 * *distributed* credential stuffing: an attacker who rotates IPs and spreads
 * guesses across many accounts keeps every individual bucket under the
 * threshold while still testing thousands of password pairs in aggregate.
 * CAPTCHA (Turnstile) after repeated failures adds a human/bot gate that is
 * not defeated by IP rotation alone. Grep confirmed no captcha/turnstile
 * existed in the repo before this control was added.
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

/**
 * Step-up/MFA verification accepts a 6-digit OTP or a password fallback —
 * both brute-forceable — but had no rate limiting at all. Keyed by the
 * already-authenticated caller's user id (requireAuth runs before this).
 */
export const mfaRateLimitByAccount = rateLimit({
  keyPrefix: "mfa-account",
  max: 10,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.user?.id ?? "unknown",
});

/** MFA enrollment init/confirm — throttle secret regeneration / OTP guessing per user. */
export const mfaSetupRateLimitByAccount = rateLimit({
  keyPrefix: "mfa-setup",
  max: 10,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.user?.id ?? "unknown",
});

/** Post-password "select the matching icon" human-check verification — throttle guessing by IP. */
export const humanCheckRateLimitByIp = rateLimit({
  keyPrefix: "human-check-ip",
  max: 30,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});

/** Refresh-token rotation endpoint — coarse per-IP throttle against abuse/DoS. */
export const refreshRateLimitByIp = rateLimit({
  keyPrefix: "refresh-ip",
  max: 60,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});

/** Payment gateway webhook — HMAC-verified, but still worth an IP-based ceiling against flooding. */
export const webhookRateLimitByIp = rateLimit({
  keyPrefix: "webhook-ip",
  max: 100,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});

/** Signed file-download tokens have no session — throttle token-guessing/scraping by IP. */
export const fileDownloadRateLimitByIp = rateLimit({
  keyPrefix: "file-download-ip",
  max: 30,
  windowSeconds: 60,
  keyFn: (req) => req.ip ?? "unknown",
});

/** Password-reset request — throttle email bombing / enumeration timing noise. */
export const forgotPasswordRateLimitByIp = rateLimit({
  keyPrefix: "forgot-password-ip",
  max: 10,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});

export const forgotPasswordRateLimitByEmail = rateLimit({
  keyPrefix: "forgot-password-email",
  max: 5,
  windowSeconds: 15 * 60,
  keyFn: (req) => String(req.body?.email ?? "unknown").toLowerCase(),
});

export const resetPasswordRateLimitByIp = rateLimit({
  keyPrefix: "reset-password-ip",
  max: 20,
  windowSeconds: 15 * 60,
  keyFn: (req) => req.ip ?? "unknown",
});
