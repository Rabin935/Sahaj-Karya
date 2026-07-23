import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { decryptField, encryptField } from "../../lib/crypto";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { assertNotPeerHrRecord } from "../../lib/peerIsolation";
import { createDraftBatch, approveBatch, disburseBatch } from "./payroll.service";

function serializeRecord(record: { id: string; baseSalary: string; allowances: unknown; taxBracket: string; effectiveFrom: Date }) {
  return {
    id: record.id,
    baseSalary: Number(decryptField(record.baseSalary)),
    allowances: Number(record.allowances),
    taxBracket: record.taxBracket,
    effectiveFrom: record.effectiveFrom,
  };
}

export async function getMyPayroll(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");

  const [records, transactions] = await Promise.all([
    prisma.payrollRecord.findMany({ where: { employeeId: req.user!.employeeId }, orderBy: { effectiveFrom: "desc" } }),
    prisma.payrollTransaction.findMany({ where: { employeeId: req.user!.employeeId }, orderBy: { createdAt: "desc" }, include: { batch: { select: { period: true, status: true } } } }),
  ]);

  await recordAudit({ actorId: req.user!.id, action: AuditActions.VIEW_SALARY, resourceType: "employee", resourceId: req.user!.employeeId, ipAddress: req.ip });

  return res.json({ records: records.map(serializeRecord), transactions });
}

export async function getEmployeeSalary(req: Request, res: Response) {
  await assertNotPeerHrRecord(req, req.params.employeeId, "salary record");
  const records = await prisma.payrollRecord.findMany({ where: { employeeId: req.params.employeeId }, orderBy: { effectiveFrom: "desc" } });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.VIEW_SALARY, resourceType: "employee", resourceId: req.params.employeeId, ipAddress: req.ip });

  return res.json({ records: records.map(serializeRecord) });
}

export async function updateSalary(req: Request, res: Response) {
  await assertNotPeerHrRecord(req, req.params.employeeId, "salary record");
  const { baseSalary, allowances, taxBracket, effectiveFrom } = req.body as {
    baseSalary: number;
    allowances: number;
    taxBracket: string;
    effectiveFrom?: Date;
  };

  const employee = await prisma.employee.findUnique({ where: { id: req.params.employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  const record = await prisma.payrollRecord.create({
    data: {
      employeeId: req.params.employeeId,
      baseSalary: encryptField(String(baseSalary)),
      allowances,
      taxBracket,
      effectiveFrom: effectiveFrom ?? new Date(),
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.UPDATE_SALARY, resourceType: "employee", resourceId: req.params.employeeId, ipAddress: req.ip });

  return res.status(201).json(serializeRecord(record));
}

export async function createBatch(req: Request, res: Response) {
  const { period } = req.body as { period: string };
  const batch = await createDraftBatch(period, req.user!.id);

  await recordAudit({ actorId: req.user!.id, action: AuditActions.RUN_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id, ipAddress: req.ip, metadata: { period } });

  return res.status(201).json(batch);
}

export async function getBatch(req: Request, res: Response) {
  const batch = await prisma.payrollBatch.findUnique({ where: { id: req.params.id }, include: { transactions: true } });
  if (!batch) throw new HttpError(404, "Batch not found");
  return res.json(batch);
}

export async function listBatches(_req: Request, res: Response) {
  const batches = await prisma.payrollBatch.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { transactions: true } } },
  });
  return res.json(batches);
}

export async function approveBatchHandler(req: Request, res: Response) {
  const batch = await approveBatch(req.params.id, req.user!.id);
  await recordAudit({ actorId: req.user!.id, action: AuditActions.APPROVE_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id, ipAddress: req.ip });
  return res.json(batch);
}

export async function disburseBatchHandler(req: Request, res: Response) {
  const batch = await disburseBatch(req.params.id, req.user!.id);
  await recordAudit({ actorId: req.user!.id, action: AuditActions.DISBURSE_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id, ipAddress: req.ip, metadata: { status: batch.status } });
  return res.json(batch);
}

export async function getTransaction(req: Request, res: Response) {
  const txn = await prisma.payrollTransaction.findUnique({ where: { id: req.params.id }, include: { batch: { select: { period: true, status: true } } } });
  if (!txn) throw new HttpError(404, "Transaction not found");
  return res.json(txn);
}
