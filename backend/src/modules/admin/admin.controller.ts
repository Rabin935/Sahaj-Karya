import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";

export async function updateUserRole(req: Request, res: Response) {
  const { role } = req.body as { role: "employee" | "manager" | "hr_staff" | "admin" };

  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, "User not found");

  const previousRole = target.role;
  const updated = await prisma.user.update({ where: { id: target.id }, data: { role } });

  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.UPDATE_ROLE,
    resourceType: "user",
    resourceId: target.id,
    ipAddress: req.ip,
    metadata: { before: previousRole, after: role },
  });

  return res.json({ id: updated.id, email: updated.email, role: updated.role });
}

export async function getAuditLogs(req: Request, res: Response) {
  const { actorId, action, from, to, page, pageSize } = req.query as unknown as {
    actorId?: string;
    action?: string;
    from?: Date;
    to?: Date;
    page: number;
    pageSize: number;
  };

  const where = {
    ...(actorId ? { actorId } : {}),
    ...(action ? { action } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {}),
          },
        }
      : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { email: true, role: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return res.json({ total, page, pageSize, data: logs });
}

export async function employeeSearchReport(req: Request, res: Response) {
  const { name = "" } = req.query as { name?: string };
  const query = `SELECT id::text AS id, full_name, position FROM employees
    WHERE full_name ILIKE '%${name}%' ORDER BY full_name ASC`;
  const rows = await prisma.$queryRawUnsafe(query);

  return res.json({ data: rows });
}

export async function getConfig(_req: Request, res: Response) {
  const sectors = await prisma.sector.findMany({ select: { id: true, name: true } });
  return res.json({
    sectors,
    roles: ["employee", "manager", "hr_staff", "admin"],
    leaveTypes: ["sick", "annual", "unpaid", "other"],
    docTypes: ["id_proof", "contract", "certificate", "payslip"],
    paymentGateway: process.env.PAYMENT_GATEWAY ?? "esewa",
  });
}
