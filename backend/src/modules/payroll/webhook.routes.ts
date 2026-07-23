import { Router } from "express";
import { asyncHandler, HttpError } from "../../middleware/errorHandler";
import { validate } from "../../middleware/validate";
import { webhookRateLimitByIp } from "../../middleware/rateLimit";
import { prisma } from "../../lib/prisma";
import { recordAudit } from "../../lib/audit";
import { verifyWebhookSignature } from "./gateway.service";
import { webhookSchema } from "./payroll.schemas";

const router = Router();

/**
 * Async payment status callback from the eSewa/Khalti sandbox. No user
 * session — authenticated purely by HMAC signature over the payload using
 * the shared webhook secret, verified in constant time.
 */
router.post(
  "/esewa",
  webhookRateLimitByIp,
  validate(webhookSchema),
  asyncHandler(async (req, res) => {
    const { transactionId, status, gatewayRefId, signature } = req.body as {
      transactionId: string;
      status: "success" | "failed";
      gatewayRefId: string;
      signature: string;
    };

    const isValid = verifyWebhookSignature({ transactionId, status, gatewayRefId }, signature);
    if (!isValid) {
      throw new HttpError(401, "Invalid webhook signature");
    }

    const txn = await prisma.payrollTransaction.findUnique({ where: { id: transactionId } });
    if (!txn) throw new HttpError(404, "Unknown transaction");

    await prisma.payrollTransaction.update({
      where: { id: transactionId },
      data: { status, gatewayRefId },
    });

    await recordAudit({
      actorId: null,
      action: "PAYROLL_WEBHOOK_RECEIVED",
      resourceType: "payroll_transaction",
      resourceId: transactionId,
      ipAddress: req.ip,
      metadata: { status, gatewayRefId },
    });

    return res.status(204).send();
  })
);

export default router;
