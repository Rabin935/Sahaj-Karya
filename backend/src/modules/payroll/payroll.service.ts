import PDFDocument from "pdfkit";
import { prisma } from "../../lib/prisma";
import { decryptField } from "../../lib/crypto";
import { HttpError } from "../../middleware/errorHandler";
import { disburseViaGateway } from "./gateway.service";
import { buildStorageKey, saveFile } from "../../lib/storage";
import { recordAudit } from "../../lib/audit";
import {
  assertPayrollApproveAllowed,
  assertPayrollDisburseAllowed,
  type PayrollBatchStatus,
} from "../../lib/workflow";
import { emitPayrollStatus } from "../../realtime/notify";

function periodToDateRange(period: string): { start: Date; end: Date; daysInMonth: number } {
  const [year, month] = period.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));
  const daysInMonth = end.getUTCDate();
  return { start, end, daysInMonth };
}

function countUnpaidLeaveDays(leaves: { startDate: Date; endDate: Date }[], rangeStart: Date, rangeEnd: Date): number {
  let days = 0;
  for (const leave of leaves) {
    const start = leave.startDate > rangeStart ? leave.startDate : rangeStart;
    const end = leave.endDate < rangeEnd ? leave.endDate : rangeEnd;
    const diff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    if (diff > 0) days += diff;
  }
  return days;
}

/** Server-side net pay calculation. Nothing here is ever accepted from the client. */
export async function computeNetPay(employeeId: string, period: string) {
  const record = await prisma.payrollRecord.findFirst({
    where: { employeeId },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!record) {
    throw new HttpError(400, `No payroll record configured for employee ${employeeId}`, {
      publicMessage: "No payroll record configured for this employee",
      code: "PAYROLL_RECORD_MISSING",
    });
  }

  const { start, end, daysInMonth } = periodToDateRange(period);

  const unpaidLeaves = await prisma.leaveRequest.findMany({
    where: {
      employeeId,
      type: "unpaid",
      status: "approved",
      startDate: { lte: end },
      endDate: { gte: start },
    },
  });

  const baseSalary = Number(decryptField(record.baseSalary));
  const allowances = Number(record.allowances);
  const unpaidDays = countUnpaidLeaveDays(unpaidLeaves, start, end);
  const dailyRate = baseSalary / daysInMonth;
  const leaveDeduction = dailyRate * unpaidDays;
  const grossAfterLeave = Math.max(0, baseSalary + allowances - leaveDeduction);

  const taxRate = Math.max(0, Math.min(100, Number(record.taxBracket.replace("%", "")) || 0)) / 100;
  const tax = grossAfterLeave * taxRate;
  const net = Math.max(0, Math.round((grossAfterLeave - tax) * 100) / 100);

  return { net, baseSalary, allowances, unpaidDays, tax: Math.round(tax * 100) / 100 };
}

export async function createDraftBatch(period: string, runByUserId: string) {
  const existing = await prisma.payrollBatch.findUnique({ where: { period } });
  if (existing) throw new HttpError(409, `A payroll batch for period ${period} already exists (status: ${existing.status})`);

  const activeEmployees = await prisma.employee.findMany({ where: { employmentStatus: { not: "terminated" } } });

  const batch = await prisma.payrollBatch.create({
    data: { period, runBy: runByUserId, status: "draft" },
  });

  const lineItems = [];
  for (const employee of activeEmployees) {
    let amount = 0;
    try {
      const result = await computeNetPay(employee.id, period);
      amount = result.net;
    } catch {
      continue; // employee has no payroll record configured yet — skip, HR can add later
    }

    lineItems.push({
      batchId: batch.id,
      employeeId: employee.id,
      amount,
      idempotencyKey: `${batch.id}:${employee.id}:${period}`,
      status: "pending" as const,
    });
  }

  if (lineItems.length > 0) {
    await prisma.payrollTransaction.createMany({ data: lineItems });
  }

  return prisma.payrollBatch.findUniqueOrThrow({ where: { id: batch.id }, include: { transactions: true } });
}

export async function approveBatch(batchId: string, approverUserId: string) {
  const batch = await prisma.payrollBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new HttpError(404, "Batch not found");

  assertPayrollApproveAllowed({
    status: batch.status as PayrollBatchStatus,
    runByUserId: batch.runBy,
    approverUserId,
  });

  const updated = await prisma.payrollBatch.updateMany({
    where: { id: batchId, status: "draft" },
    data: { status: "approved", approvedAt: new Date(), approvedBy: approverUserId },
  });
  if (updated.count !== 1) {
    throw new HttpError(409, `Batch cannot be approved from status ${batch.status}`, {
      publicMessage: "Batch cannot be approved in its current state",
      code: "INVALID_BATCH_TRANSITION",
    });
  }

  const approved = await prisma.payrollBatch.findUniqueOrThrow({ where: { id: batchId } });
  emitPayrollStatus({ batchId: approved.id, status: approved.status, period: approved.period });
  return approved;
}

export async function disburseBatch(batchId: string, disburserUserId: string) {
  const batch = await prisma.payrollBatch.findUnique({ where: { id: batchId }, include: { transactions: true } });
  if (!batch) throw new HttpError(404, "Batch not found");

  assertPayrollDisburseAllowed({
    status: batch.status as PayrollBatchStatus,
    runByUserId: batch.runBy,
    approvedByUserId: batch.approvedBy,
    disburserUserId,
  });

  // Atomic claim: only one disburse call can move approved/partial_failure → disbursing.
  const claimed = await prisma.payrollBatch.updateMany({
    where: { id: batchId, status: { in: ["approved", "partial_failure"] } },
    data: { status: "disbursing" },
  });
  if (claimed.count !== 1) {
    throw new HttpError(409, `Batch cannot be disbursed from status ${batch.status}`, {
      publicMessage: "Batch cannot be disbursed in its current state",
      code: "INVALID_BATCH_TRANSITION",
    });
  }

  emitPayrollStatus({ batchId, status: "disbursing", period: batch.period });

  let anyFailed = false;

  for (const txn of batch.transactions) {
    if (txn.status === "success") continue; // idempotent: already disbursed, skip on retry

    // Amount always comes from the server-stored line item — never from the request body.
    const employee = await prisma.employee.findUniqueOrThrow({ where: { id: txn.employeeId } });
    const result = await disburseViaGateway({
      idempotencyKey: txn.idempotencyKey,
      employeeId: txn.employeeId,
      amount: Number(txn.amount),
      bankAccountNo: decryptField(employee.bankAccountNo),
    });

    if (result.success) {
      await prisma.payrollTransaction.update({
        where: { id: txn.id },
        data: { status: "success", gatewayRefId: result.gatewayRefId, failureReason: null },
      });
      await generatePayslipPdf(txn.employeeId, batch.period, Number(txn.amount), result.gatewayRefId, batch.runBy);
    } else {
      anyFailed = true;
      await prisma.payrollTransaction.update({
        where: { id: txn.id },
        data: { status: "failed", failureReason: result.failureReason },
      });
    }

    await recordAudit({
      actorId: disburserUserId,
      action: "PAYROLL_DISBURSEMENT_ATTEMPT",
      resourceType: "payroll_transaction",
      resourceId: txn.id,
      metadata: {
        employeeId: txn.employeeId,
        amount: Number(txn.amount),
        success: result.success,
        gatewayRefId: result.gatewayRefId,
        failureReason: result.failureReason,
      },
    });
  }

  const finalStatus = anyFailed ? "partial_failure" : "completed";
  const finished = await prisma.payrollBatch.update({
    where: { id: batchId },
    data: { status: finalStatus, disbursedAt: new Date() },
    include: { transactions: true },
  });
  emitPayrollStatus({ batchId: finished.id, status: finished.status, period: finished.period });
  return finished;
}

function renderPayslipPdf(fields: {
  period: string;
  employeeId: string;
  netPay: number;
  gatewayRefId: string;
  generatedAt: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(16).text("Sahaj-Karya — Payslip");
    doc.moveDown(0.5).fontSize(11);
    doc.text(`Period: ${fields.period}`);
    doc.text(`Employee ID: ${fields.employeeId}`);
    doc.text(`Net Pay: ${fields.netPay.toFixed(2)}`);
    doc.text(`Gateway Reference: ${fields.gatewayRefId}`);
    doc.text(`Generated: ${fields.generatedAt}`);
    doc.end();
  });
}

export async function generatePayslipPdf(employeeId: string, period: string, amount: number, gatewayRefId: string, generatedByUserId: string) {
  const generatedAt = new Date().toISOString();
  const buffer = await renderPayslipPdf({ period, employeeId, netPay: amount, gatewayRefId, generatedAt });
  const storageKey = buildStorageKey();

  await saveFile(storageKey, buffer);

  await prisma.document.create({
    data: {
      employeeId,
      docType: "payslip",
      storageKey,
      originalName: `payslip-${period}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: buffer.byteLength,
      uploadedBy: generatedByUserId,
      isVerified: true,
    },
  });
}
