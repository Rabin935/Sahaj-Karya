import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { encryptField, decryptField } from "../../lib/crypto";
import { recordAudit, AuditActions } from "../../lib/audit";

async function assertNotPeerHrRecord(req: Request, employeeId: string) {
  if (req.user!.role !== "hr_staff") return; // only HR staff is subject to peer-isolation; admin is exempt

  const targetUser = await prisma.user.findUnique({ where: { employeeId }, select: { role: true } });
  if (targetUser?.role === "hr_staff") {
    throw new HttpError(403, "HR Staff cannot access another HR Staff member's disciplinary records. Admin access required.");
  }
}

export async function createCase(req: Request, res: Response) {
  const { employeeId, category, description } = req.body as { employeeId: string; category: string; description: string };

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  await assertNotPeerHrRecord(req, employeeId);

  const disciplinaryCase = await prisma.disciplinaryCase.create({
    data: {
      employeeId,
      filedBy: req.user!.id,
      category,
      description: encryptField(description),
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.FILE_DISCIPLINARY_CASE, resourceType: "disciplinary_case", resourceId: disciplinaryCase.id, ipAddress: req.ip });

  return res.status(201).json({ ...disciplinaryCase, description });
}

export async function getCasesForEmployee(req: Request, res: Response) {
  await assertNotPeerHrRecord(req, req.params.employeeId);

  const cases = await prisma.disciplinaryCase.findMany({ where: { employeeId: req.params.employeeId }, orderBy: { createdAt: "desc" } });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.VIEW_DISCIPLINARY_CASE, resourceType: "employee", resourceId: req.params.employeeId, ipAddress: req.ip });

  return res.json(cases.map((c) => ({ ...c, description: decryptField(c.description) })));
}

export async function updateCase(req: Request, res: Response) {
  const existing = await prisma.disciplinaryCase.findUnique({ where: { id: req.params.id } });
  if (!existing) throw new HttpError(404, "Case not found");

  await assertNotPeerHrRecord(req, existing.employeeId);

  const updated = await prisma.disciplinaryCase.update({ where: { id: req.params.id }, data: req.body });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.UPDATE_DISCIPLINARY_CASE, resourceType: "disciplinary_case", resourceId: updated.id, ipAddress: req.ip, metadata: { fields: Object.keys(req.body as object) } });

  return res.json({ ...updated, description: decryptField(updated.description) });
}
