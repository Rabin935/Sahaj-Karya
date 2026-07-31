import { prisma } from "../../lib/prisma";
import { decryptField } from "../../lib/crypto";
import { HttpError } from "../../middleware/errorHandler";
import { disburseViaGateway } from "./gateway.service";
import { recordAudit, AuditActions } from "../../lib/audit";
import { kvStore } from "../../lib/kvStore";
import { computeNetPay, generatePayslipPdf } from "./payroll.service";

/**
 * AUDIT — Maker-Checker (Separation of Duties) Bypass, fixed:
 * This single-actor pay flow previously auto-created its period "shell"
 * batch with status "approved" and approvedBy == runBy == the same caller,
 * then disbursed immediately — meaning one HR/Admin account could create,
 * approve, and disburse a payment entirely alone, with no second human in
 * the loop.
 *
 * Fix: the shell batch is now created as "draft" (unapproved). A *different*
 * user must approve it — via the existing POST /api/payroll/batches/:id/approve,
 * which already enforces exactly this via assertPayrollApproveAllowed() in
 * lib/workflow.ts — before any payment for that period can be disbursed here.
 * assertPeriodApprovedByDifferentUser() below re-checks that same fact right
 * before every disbursement, keyed only on `approvedBy` rather than the
 * batch's coarse completed/partial_failure bookkeeping status (which is
 * recalculated after every payment and would otherwise incorrectly lock out
 * a brand-new employee added to an already-"completed" period). Self-payment
 * is blocked outright regardless of approval state — nobody pays themselves
 * through this flow, full stop.
 */
function assertPeriodApprovedByDifferentUser(batch: { runBy: string; approvedBy: string | null }, actorUserId: string) {
  if (!batch.approvedBy) {
    throw new HttpError(409, "This payroll period has not been approved yet", {
      publicMessage: "A different HR/Admin must approve this payroll period before any payment can be made.",
      code: "MAKER_CHECKER_VIOLATION",
    });
  }
  if (batch.approvedBy === actorUserId) {
    throw new HttpError(403, "Maker-checker violation: the approver cannot also process payments for this period", {
      publicMessage: "You approved this payroll period, so you cannot also process its payments. A different user must do so.",
      code: "MAKER_CHECKER_VIOLATION",
    });
  }
}

/**
 * Finds or creates the PayrollBatch row for `period` used as the required FK
 * container for this period's transactions. Unlike before, this never
 * auto-approves — a fresh period always starts in "draft" and needs a
 * distinct second approver before any disbursement can proceed.
 */
async function findOrCreatePayShellBatch(period: string, actorUserId: string) {
  return prisma.payrollBatch.upsert({
    where: { period },
    update: {},
    create: { period, runBy: actorUserId, status: "draft" },
  });
}

async function recalcBatchStatus(batchId: string): Promise<void> {
  const txns = await prisma.payrollTransaction.findMany({ where: { batchId }, select: { status: true } });
  if (txns.length === 0) return;
  const anyFailed = txns.some((t) => t.status === "failed");
  const anyPending = txns.some((t) => t.status === "pending");
  const status = anyPending ? "approved" : anyFailed ? "partial_failure" : "completed";
  await prisma.payrollBatch.update({ where: { id: batchId }, data: { status } });
}

export interface PayResult {
  transaction: { id: string; status: "pending" | "success" | "failed"; gatewayRefId: string | null; amount: number };
  alreadyPaid: boolean;
  message?: string;
}

/** Read-only net pay preview — no side effects, no gateway call, no step-up required. */
export async function previewPay(employeeId: string, period: string) {
  return computeNetPay(employeeId, period);
}

/**
 * Idempotency key for this flow: `${employeeId}:${period}`. Independent of,
 * and coexists with, the legacy batch flow's `${batchId}:${employeeId}:${period}`
 * format on the same @unique idempotencyKey column.
 *
 * Concurrency: a short-lived kvStore lock (the same lightweight primitive
 * already used elsewhere in this codebase for lockout/rate-limit counters —
 * see lib/kvStore.ts) guards against a double-click or duplicate request
 * racing the gateway call twice before the DB reflects "success". TTL 10s is
 * generous relative to the ~50ms simulated gateway latency.
 */
export async function payEmployeeForPeriod(
  employeeId: string,
  period: string,
  actorUserId: string,
  actorEmployeeId: string | null,
  ipAddress: string | null
): Promise<PayResult> {
  // No one pays themselves through this flow, regardless of approval state.
  if (actorEmployeeId && employeeId === actorEmployeeId) {
    throw new HttpError(403, "You cannot pay your own linked employee record", {
      publicMessage: "You cannot pay your own linked employee record",
      code: "SELF_PAYMENT_BLOCKED",
    });
  }

  const idempotencyKey = `${employeeId}:${period}`;

  const existing = await prisma.payrollTransaction.findUnique({ where: { idempotencyKey } });
  if (existing?.status === "success") {
    return { transaction: serializeTxn(existing), alreadyPaid: true };
  }

  const lockKey = `payroll:lock:${idempotencyKey}`;
  const claim = await kvStore.incr(lockKey, 10);
  if (claim > 1) {
    throw new HttpError(409, "A payment for this employee and period is already in progress");
  }

  try {
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) throw new HttpError(404, "Employee not found");
    if (employee.employmentStatus === "terminated") {
      throw new HttpError(409, "This employee is terminated and cannot be paid", {
        publicMessage: "This employee is terminated and cannot be paid",
        code: "EMPLOYEE_TERMINATED",
      });
    }

    const batch = await findOrCreatePayShellBatch(period, actorUserId);
    assertPeriodApprovedByDifferentUser(batch, actorUserId);

    // Never trust a client amount — always recalculated server-side.
    const { net } = await computeNetPay(employeeId, period);

    const txn = await prisma.payrollTransaction.upsert({
      where: { idempotencyKey },
      update: { amount: net },
      create: { batchId: batch.id, employeeId, amount: net, idempotencyKey, status: "pending" },
    });

    const result = await disburseViaGateway({
      idempotencyKey,
      employeeId,
      amount: net,
      bankAccountNo: decryptField(employee.bankAccountNo),
    });

    const updated = await prisma.payrollTransaction.update({
      where: { id: txn.id },
      data: result.success
        ? { status: "success", gatewayRefId: result.gatewayRefId, failureReason: null, processedBy: actorUserId }
        : { status: "failed", failureReason: result.failureReason, processedBy: actorUserId },
    });

    if (result.success) {
      await generatePayslipPdf(employeeId, period, net, result.gatewayRefId, actorUserId);
    }

    await recordAudit({
      actorId: actorUserId,
      action: AuditActions.PAYMENT_PROCESSED,
      resourceType: "payroll_transaction",
      resourceId: txn.id,
      ipAddress,
      metadata: {
        employeeId,
        period,
        amount: net,
        success: result.success,
        gatewayRefId: result.gatewayRefId,
        failureReason: result.failureReason,
      },
    });

    await recalcBatchStatus(batch.id);

    return {
      transaction: serializeTxn(updated),
      alreadyPaid: false,
      // Generic, client-facing message only — never echo the raw failureReason here.
      message: result.success ? undefined : "Payment could not be processed. See Payment History for details.",
    };
  } finally {
    await kvStore.del(lockKey);
  }
}

/** Sequential, not Promise.all — see lock/batch-status race rationale in the plan. */
export async function payAllPendingForPeriod(period: string, actorUserId: string, actorEmployeeId: string | null, ipAddress: string | null) {
  // Fail fast with one clear error rather than quietly marking every
  // employee "skipped" — the batch-approval requirement applies to the
  // whole period, not per employee.
  const batch = await findOrCreatePayShellBatch(period, actorUserId);
  assertPeriodApprovedByDifferentUser(batch, actorUserId);

  const employees = await prisma.employee.findMany({
    where: { employmentStatus: { not: "terminated" } },
    select: { id: true },
  });

  let succeeded = 0;
  let failed = 0;
  let alreadyPaid = 0;
  let skipped = 0;

  for (const emp of employees) {
    const existing = await prisma.payrollTransaction.findUnique({
      where: { idempotencyKey: `${emp.id}:${period}` },
    });
    if (existing?.status === "success") {
      alreadyPaid++;
      continue;
    }

    try {
      const { transaction, alreadyPaid: skippedAsPaid } = await payEmployeeForPeriod(emp.id, period, actorUserId, actorEmployeeId, ipAddress);
      if (skippedAsPaid) alreadyPaid++;
      else if (transaction.status === "success") succeeded++;
      else failed++;
    } catch {
      // e.g. PAYROLL_RECORD_MISSING, or this row is the actor's own linked
      // employee (self-payment blocked) — don't abort the whole bulk run.
      skipped++;
    }
  }

  return { period, total: employees.length, succeeded, failed, alreadyPaid, skipped };
}

function serializeTxn(t: { id: string; status: string; gatewayRefId: string | null; amount: unknown }) {
  return {
    id: t.id,
    status: t.status as "pending" | "success" | "failed",
    gatewayRefId: t.gatewayRefId,
    amount: Number(t.amount),
  };
}
