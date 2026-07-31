import { Prisma } from "@prisma/client";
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

/**
 * Unified Managers/Employees payroll table backing the redesigned payroll
 * page: one row per active employee, with their current-period payment
 * status and most recent successful payment date, batched into 3 queries
 * (no N+1). Role bucketing uses employee.user.role (role lives on User, not
 * Employee) — employees with no linked User account, or whose role is
 * employee/hr_staff/admin, are bucketed as "Employees"; only role "manager"
 * is bucketed as "Managers".
 */
export async function getOverview(req: Request, res: Response) {
  const { period } = req.query as unknown as { period: string };

  const employees = await prisma.employee.findMany({
    where: { employmentStatus: { not: "terminated" } },
    include: { user: { select: { role: true } }, sector: { select: { name: true } } },
    orderBy: { fullName: "asc" },
  });
  const employeeIds = employees.map((e) => e.id);

  const [records, currentTxns, successTxns] = await Promise.all([
    prisma.payrollRecord.findMany({ where: { employeeId: { in: employeeIds } }, orderBy: { effectiveFrom: "desc" } }),
    prisma.payrollTransaction.findMany({ where: { idempotencyKey: { in: employeeIds.map((id) => `${id}:${period}`) } } }),
    prisma.payrollTransaction.findMany({ where: { employeeId: { in: employeeIds }, status: "success" }, orderBy: { createdAt: "desc" } }),
  ]);

  const latestSalaryByEmp = new Map<string, (typeof records)[number]>();
  for (const r of records) if (!latestSalaryByEmp.has(r.employeeId)) latestSalaryByEmp.set(r.employeeId, r);

  const currentTxnByEmp = new Map(currentTxns.map((t) => [t.employeeId, t]));

  const lastPaidByEmp = new Map<string, Date>();
  for (const t of successTxns) if (!lastPaidByEmp.has(t.employeeId)) lastPaidByEmp.set(t.employeeId, t.createdAt);

  const rows = employees.map((e) => {
    const record = latestSalaryByEmp.get(e.id);
    const currentTxn = currentTxnByEmp.get(e.id);
    return {
      employeeId: e.id,
      fullName: e.fullName,
      position: e.position,
      sectorName: e.sector.name,
      baseSalary: record ? Number(decryptField(record.baseSalary)) : null,
      lastPaidAt: lastPaidByEmp.get(e.id)?.toISOString() ?? null,
      // "No transaction row yet this period" is treated as Pending.
      currentStatus: currentTxn?.status ?? "pending",
      currentAmount: currentTxn ? Number(currentTxn.amount) : null,
      currentGatewayRefId: currentTxn?.gatewayRefId ?? null,
      isManager: e.user?.role === "manager",
    };
  });

  return res.json({
    period,
    managers: rows.filter((r) => r.isManager).map(({ isManager, ...r }) => r),
    employees: rows.filter((r) => !r.isManager).map(({ isManager, ...r }) => r),
  });
}

/** Payment History: paginated, filterable, append-only log of every processed transaction. hr/admin only. */
export async function listTransactionHistory(req: Request, res: Response) {
  const { employeeId, status, period, dateFrom, dateTo, page, pageSize } = req.query as unknown as {
    employeeId?: string;
    status?: "pending" | "success" | "failed";
    period?: string;
    dateFrom?: Date;
    dateTo?: Date;
    page: number;
    pageSize: number;
  };

  const where: Prisma.PayrollTransactionWhereInput = {
    ...(employeeId ? { employeeId } : {}),
    ...(status ? { status } : {}),
    ...(period ? { batch: { period } } : {}),
    ...(dateFrom || dateTo
      ? { createdAt: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.payrollTransaction.count({ where }),
    prisma.payrollTransaction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        employee: { select: { id: true, fullName: true } },
        batch: { select: { period: true } },
        processedByUser: { select: { id: true, email: true } },
      },
    }),
  ]);

  const data = rows.map((t) => ({
    id: t.id,
    employeeId: t.employeeId,
    employeeName: t.employee.fullName,
    period: t.batch.period,
    amount: Number(t.amount),
    gatewayRefId: t.gatewayRefId,
    status: t.status,
    failureReason: t.failureReason,
    processedByEmail: t.processedByUser?.email ?? null,
    createdAt: t.createdAt,
  }));

  return res.json({ total, page, pageSize, data });
}
