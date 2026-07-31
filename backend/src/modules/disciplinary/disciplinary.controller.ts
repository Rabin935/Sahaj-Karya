import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { encryptField, decryptField } from "../../lib/crypto";
import { recordAudit, AuditActions } from "../../lib/audit";
import { assertNotPeerHrRecord } from "../../lib/peerIsolation";
import { sanitizePlainText } from "../../lib/sanitize";

export async function createCase(req: Request, res: Response) {
  const { employeeId, category, description } = req.body as { employeeId: string; category: string; description: string };

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  await assertNotPeerHrRecord(req, employeeId, "disciplinary records");

  const sanitizedDescription = sanitizePlainText(description);

  const disciplinaryCase = await prisma.disciplinaryCase.create({
    data: {
      employeeId,
      filedBy: req.user!.id,
      category,
      description: encryptField(sanitizedDescription),
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.FILE_DISCIPLINARY_CASE, resourceType: "disciplinary_case", resourceId: disciplinaryCase.id, ipAddress: req.ip });

  return res.status(201).json({ ...disciplinaryCase, description: sanitizedDescription });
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

  // Allowlisted fields only — never `data: req.body` (mass-assignment).
  const { status, category } = req.body as { status?: "open" | "investigating" | "closed"; category?: string };
  const updated = await prisma.disciplinaryCase.update({
    where: { id: req.params.id },
    data: {
      ...(status !== undefined ? { status } : {}),
      ...(category !== undefined ? { category } : {}),
    },
  });

  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.UPDATE_DISCIPLINARY_CASE,
    resourceType: "disciplinary_case",
    resourceId: updated.id,
    ipAddress: req.ip,
    metadata: { fields: Object.keys(req.body as object) },
  });

  return res.json({ ...updated, description: decryptField(updated.description) });
}
