import crypto from "crypto";
import { env } from "../../config/env";

/**
 * Simulated eSewa/Khalti sandbox disbursement call. In a real deployment
 * this would hit the gateway's REST API with the merchant credentials; here
 * it deterministically "succeeds" so the rest of the workflow (idempotency,
 * audit trail, payslip generation) can be exercised end-to-end without a
 * live sandbox account.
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
  if (params.amount <= 0) {
    return { success: false, gatewayRefId: "", failureReason: "Computed net pay is zero or negative" };
  }
  if (!params.bankAccountNo) {
    return { success: false, gatewayRefId: "", failureReason: "No bank account on file for employee" };
  }

  // Simulated network latency for a more realistic demo.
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
