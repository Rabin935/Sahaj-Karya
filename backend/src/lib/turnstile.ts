import { env } from "../config/env";
import { logger } from "./logger";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileVerifyResult {
  success: boolean;
  errorCodes?: string[];
}

/**
 * Verify a Cloudflare Turnstile token with the siteverify API.
 * Destination is a fixed first-party constant (not request-controlled).
 */
export async function verifyTurnstileToken(
  token: string,
  remoteIp?: string | null,
): Promise<TurnstileVerifyResult> {
  if (!token || typeof token !== "string" || token.trim().length === 0) {
    return { success: false, errorCodes: ["missing-input-response"] };
  }

  // Isolated demos / offline CI: skip live Cloudflare when explicitly enabled.
  if (process.env.TURNSTILE_SKIP_VERIFY === "1" && !env.isProduction) {
    if (token === "poc-invalid-token") {
      return { success: false, errorCodes: ["invalid-input-response"] };
    }
    return { success: true };
  }

  const body = new URLSearchParams();
  body.set("secret", env.turnstileSecretKey);
  body.set("response", token);
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      logger.warn("Turnstile siteverify HTTP error", { status: res.status });
      return { success: false, errorCodes: [`http-${res.status}`] };
    }
    const data = (await res.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    return {
      success: data.success === true,
      errorCodes: data["error-codes"],
    };
  } catch (err) {
    logger.warn("Turnstile siteverify failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return { success: false, errorCodes: ["siteverify-unreachable"] };
  }
}
