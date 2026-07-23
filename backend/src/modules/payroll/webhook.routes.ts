import { Router } from "express";
import { asyncHandler, HttpError } from "../../middleware/errorHandler";
import { validate } from "../../middleware/validate";
import { webhookRateLimitByIp } from "../../middleware/rateLimit";
import { prisma } from "../../lib/prisma";
import { recordAudit } from "../../lib/audit";
import { verifyWebhookSignature } from "./gateway.service";
import { webhookSchema } from "./payroll.schemas";
import { emitPayrollStatus } from "../../realtime/notify";

const router = Router();

/**
 * Async payment status callback from the eSewa/Khalti sandbox. No user
 * session — authenticated purely by HMAC signature over the payload using
 * the shared webhook secret, verified in constant time.
 *
 * Status updates are only accepted while the parent batch is in an active
 * disbursement state and the transaction is still pending/failed — webhooks
 * cannot skip draft→approve or flip completed successes arbitrarily.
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

    const txn = await prisma.payrollTransaction.findUnique({
      where: { id: transactionId },
      include: { batch: true },
    });
    if (!txn) throw new HttpError(404, "Unknown transaction");

    const batchStatus = txn.batch.status;
    if (batchStatus !== "disbursing" && batchStatus !== "partial_failure") {
      throw new HttpError(
        409,
        `Webhook rejected: batch is "${batchStatus}" (expected disbursing or partial_failure)`,
      );
    }

    if (txn.status === "success") {
      // Idempotent ack — do not allow flipping success → failed via webhook.
      return res.status(204).send();
    }
    if (txn.status !== "pending" && txn.status !== "failed") {
      throw new HttpError(409, `Webhook rejected: transaction is "${txn.status}"`);
    }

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
      metadata: { status, gatewayRefId, batchStatus },
    });

    emitPayrollStatus({
      batchId: txn.batchId,
      status: batchStatus,
      period: txn.batch.period,
    });

    return res.status(204).send();
  })
);

export default router;
