import dotenv from "dotenv";
import path from "path";
import crypto from "crypto";

dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** Reject short / dictionary secrets. Override only for isolated attack demos. */
const MIN_JWT_SECRET_BYTES = 32;
const WEAK_SECRET_BLOCKLIST = new Set([
  "secret",
  "password",
  "changeme",
  "jwt_secret",
  "access",
  "refresh",
  "123456",
  "qwerty",
]);

function requireStrongJwtSecret(name: string): string {
  const value = required(name);
  if (process.env.JWT_ALLOW_WEAK_SECRETS === "1") {
    // Isolated attack demos only — never enable in production.
    return value;
  }
  const buf = Buffer.from(value, "utf8");
  if (buf.length < MIN_JWT_SECRET_BYTES) {
    throw new Error(
      `${name} must be at least ${MIN_JWT_SECRET_BYTES} bytes of high-entropy material ` +
        `(got ${buf.length}). Generate with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`,
    );
  }
  if (WEAK_SECRET_BLOCKLIST.has(value.toLowerCase())) {
    throw new Error(`${name} matches a known-weak dictionary value; rotate to a random secret`);
  }
  // Shannon-ish floor: reject secrets that are almost entirely one character class / repeated.
  const unique = new Set(value).size;
  if (unique < 10) {
    throw new Error(`${name} has insufficient entropy (too few unique characters); rotate the secret`);
  }
  return value;
}

function parseAccessTtl(raw: string | undefined): string {
  const ttl = raw ?? "15m";
  // Enforce ≤ 15 minutes for access tokens.
  const match = /^(\d+)(s|m|h|d)$/i.exec(ttl.trim());
  if (!match) {
    throw new Error(`JWT_ACCESS_TTL must look like "15m" or "900s" (got "${ttl}")`);
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const seconds =
    unit === "s" ? amount : unit === "m" ? amount * 60 : unit === "h" ? amount * 3600 : amount * 86400;
  if (seconds > 15 * 60) {
    throw new Error(`JWT_ACCESS_TTL must be ≤ 15 minutes (got "${ttl}" = ${seconds}s)`);
  }
  if (seconds <= 0) {
    throw new Error(`JWT_ACCESS_TTL must be positive (got "${ttl}")`);
  }
  return ttl;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT ?? 4000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:3000",
  /**
   * Canonical public application origin for emails, invites, and redirects.
   * NEVER derived from Host / X-Forwarded-Host. Defaults to CLIENT_ORIGIN in dev.
   */
  appUrl: (process.env.APP_URL ?? process.env.CLIENT_ORIGIN ?? "http://localhost:3000").replace(/\/$/, ""),
  /** Optional comma-separated Host allow-list for the app (defense in depth behind Nginx). */
  allowedHosts: (process.env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),

  databaseUrl: required("DATABASE_URL"),

  jwtAccessSecret: requireStrongJwtSecret("JWT_ACCESS_SECRET"),
  jwtRefreshSecret: requireStrongJwtSecret("JWT_REFRESH_SECRET"),
  jwtAccessTtl: parseAccessTtl(process.env.JWT_ACCESS_TTL),
  jwtRefreshTtlDays: Number(process.env.JWT_REFRESH_TTL_DAYS ?? 7),

  fieldEncryptionKey: required("FIELD_ENCRYPTION_KEY"),

  redisUrl: process.env.REDIS_URL,

  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? "./uploads"),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 10),
  signedUrlTtlMin: Number(process.env.SIGNED_URL_TTL_MIN ?? 10),

  paymentGateway: process.env.PAYMENT_GATEWAY ?? "esewa",
  /**
   * Webhook HMAC secret. Previously fell back to a hard-coded literal
   * ("dev-webhook-secret-change-me") if unset — anyone who read the source
   * (public, since it's committed) could forge gateway callbacks against any
   * deployment that forgot to set this. Now required in production and
   * dev-defaulted only to a random per-boot value, never a fixed string, so
   * an unset var can never silently degrade to a guessable secret.
   */
  paymentWebhookSecret: (() => {
    const value = process.env.PAYMENT_WEBHOOK_SECRET;
    const isProd = process.env.NODE_ENV === "production";
    if (!value) {
      if (isProd) {
        throw new Error("Missing required environment variable: PAYMENT_WEBHOOK_SECRET");
      }
      return crypto.randomBytes(32).toString("base64url");
    }
    return value;
  })(),
  /** Base URL disbursement calls are made against once the gateway integration is real, not simulated. Must resolve to a host in paymentGatewayAllowedHosts (see lib/safeOutboundFetch.ts). */
  paymentGatewayBaseUrl: process.env.PAYMENT_GATEWAY_BASE_URL ?? "https://rc-epay.esewa.com.np",
  /** Outbound-request allow-list for the payment gateway — never accept a gateway URL from request input. */
  paymentGatewayAllowedHosts: (process.env.PAYMENT_GATEWAY_ALLOWED_HOSTS ?? "rc-epay.esewa.com.np,epay.esewa.com.np,khalti.com,a.khalti.com")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),

  /**
   * Cloudflare Turnstile secret for login CAPTCHA siteverify.
   * Required in production. In development, defaults to Cloudflare's
   * always-pass test secret if unset (https://developers.cloudflare.com/turnstile/troubleshooting/testing/).
   */
  turnstileSecretKey: (() => {
    const value = process.env.TURNSTILE_SECRET_KEY;
    const isProd = process.env.NODE_ENV === "production";
    if (!value) {
      if (isProd) {
        throw new Error("Missing required environment variable: TURNSTILE_SECRET_KEY");
      }
      return "1x0000000000000000000000000000000AA";
    }
    return value;
  })(),

  /**
   * eSewa merchant credentials. Read server-side only, never returned in any
   * API response — see gateway.service.ts. The gateway call itself is still
   * simulated (no real network request to esewa.com.np), so these values are
   * currently unused by any outbound call, but are wired through so a real
   * `safeFetch` integration has a real drop-in point. Dev defaults are
   * eSewa's own publicly-documented RC sandbox test merchant credentials.
   */
  esewaMerchantCode: (() => {
    const value = process.env.ESEWA_MERCHANT_CODE;
    const isProd = process.env.NODE_ENV === "production";
    if (!value) {
      if (isProd) {
        throw new Error("Missing required environment variable: ESEWA_MERCHANT_CODE");
      }
      return "EPAYTEST";
    }
    return value;
  })(),
  esewaSecretKey: (() => {
    const value = process.env.ESEWA_SECRET_KEY;
    const isProd = process.env.NODE_ENV === "production";
    if (!value) {
      if (isProd) {
        throw new Error("Missing required environment variable: ESEWA_SECRET_KEY");
      }
      return "8gBm/:&EnhH.1/q";
    }
    return value;
  })(),

  /**
   * Cloudinary (profile picture storage). Optional at boot — only enforced
   * lazily by lib/cloudinary.ts when an avatar upload is actually attempted,
   * so instances that don't use the feature don't need real credentials.
   */
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME,
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY,
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET,
  cloudinaryFolder: process.env.CLOUDINARY_FOLDER ?? "sahaj-karya/profiles",
};
