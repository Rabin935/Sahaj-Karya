import winston from "winston";
import { env } from "../config/env";

/** Keys (case-insensitive) whose values must never appear in logs. */
const SENSITIVE_KEY =
  /^(password|passwordhash|passwd|pwd|token|accesstoken|refreshtoken|authorization|cookie|set-cookie|nationalid|ssn|bankaccount|bankaccountno|basesalary|salary|allowances|mfasecret|otp|secret|apikey|privatekey|jwt|devresetlink|resetlink|invitelink)$/i;

const REDACTED = "[REDACTED]";

function scrubValue(key: string | undefined, value: unknown, depth: number): unknown {
  if (depth > 8) return "[Truncated]";
  if (key && SENSITIVE_KEY.test(key.replace(/[_-]/g, ""))) {
    return REDACTED;
  }
  if (typeof value === "string") {
    // Scrub bearer tokens / JWT-shaped strings even without a sensitive key name.
    if (/^Bearer\s+\S+/i.test(value)) return "Bearer [REDACTED]";
    if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return REDACTED;
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrubValue(undefined, v, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = scrubValue(k, v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Deep-redact sensitive fields before a log record is written. */
export function scrubForLog<T>(input: T): T {
  return scrubValue(undefined, input, 0) as T;
}

const redactFormat = winston.format((info) => {
  // Mutate in place so winston LEVEL/MESSAGE symbols survive (required by colorize).
  for (const [k, v] of Object.entries(info)) {
    if (k === "level" || k === "message" || k === "timestamp" || k === "stack") continue;
    info[k] = scrubValue(k, v, 0);
  }
  if (typeof info.message === "string") {
    info.message = scrubValue("message", info.message, 0) as string;
  }
  return info;
});

export const logger = winston.createLogger({
  level: env.isProduction ? "info" : "debug",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    redactFormat(),
    env.isProduction ? winston.format.json() : winston.format.combine(winston.format.colorize(), winston.format.simple()),
  ),
  transports: [new winston.transports.Console()],
});
