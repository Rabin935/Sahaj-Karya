import crypto from "crypto";
import { env } from "../../config/env";
import { validateOutboundUrlShape } from "../../lib/safeOutboundFetch";

/**
 * Simulated eSewa/Khalti sandbox disbursement call. In a real deployment
 * this would hit the gateway's REST API with the merchant credentials; here
 * it deterministically "succeeds" so the rest of the workflow (idempotency,
 * audit trail, payslip generation) can be exercised end-to-end without a
 * live sandbox account.
 *
 * The gateway base URL is still validated against the outbound allow-list
 * even though no request is actually sent yet — this is deliberate: it's a
 * cheap, always-on guardrail against a misconfigured PAYMENT_GATEWAY_BASE_URL
 * (env, never request input) ever pointing somewhere unsafe, and it is
 * exactly the check a real implementation MUST perform before calling
 * `safeFetch(env.paymentGatewayBaseUrl + path, { allowList: env.paymentGatewayAllowedHosts })`
 * in place of the simulated block below. Never accept a gateway/callback URL
 * from request input — the base URL is env-configured only.
 *
 * `env.esewaMerchantCode`/`env.esewaSecretKey` are the merchant credentials a
 * real call would sign the request with (e.g. as form fields / an HMAC over
 * the payload, per eSewa's v2 ePay spec) — read server-side only, never
 * returned in any API response. Unused by the simulated block below.
 */
export interface GatewayDisburseResult {
  success: boolean;
  gatewayRefId: string;
  failureReason?: string;
}

export async function disburseViaGateway(params: {
  idempotencyKey: string;
  employeeId: string;
  amount: number;
  bankAccountNo: string;
}): Promise<GatewayDisburseResult> {
  // Fails closed at startup-adjacent time (first disbursement) rather than
  // silently sending real money-movement calls to an unvetted host.
  validateOutboundUrlShape(env.paymentGatewayBaseUrl, env.paymentGatewayAllowedHosts);

  if (params.amount <= 0) {
    return { success: false, gatewayRefId: "", failureReason: "Computed net pay is zero or negative" };
  }
  if (!params.bankAccountNo) {
    return { success: false, gatewayRefId: "", failureReason: "No bank account on file for employee" };
  }

  // Simulated network latency for a more realistic demo. A real
  // implementation replaces this block with:
  //   const res = await safeFetch(`${env.paymentGatewayBaseUrl}/api/disburse`, {
  //     method: "POST",
  //     allowList: env.paymentGatewayAllowedHosts,
  //     headers: { "Content-Type": "application/json" },
  //     body: JSON.stringify({ ...params }),
  //   });
  await new Promise((resolve) => setTimeout(resolve, 50));

  const gatewayRefId = `${env.paymentGateway.toUpperCase()}-${crypto.createHash("sha256").update(params.idempotencyKey).digest("hex").slice(0, 16)}`;

  return { success: true, gatewayRefId };
}

export function signWebhookPayload(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHmac("sha256", env.paymentWebhookSecret).update(canonical).digest("hex");
}

export function verifyWebhookSignature(payload: Record<string, unknown>, signature: string): boolean {
  const expected = signWebhookPayload(payload);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
