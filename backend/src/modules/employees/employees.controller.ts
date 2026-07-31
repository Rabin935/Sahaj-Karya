import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { decryptField } from "../../lib/crypto";
import { serializeEmployee, createEmployeeWithUser, encryptEmployeeSecrets, assertSectorExists } from "./employees.service";
import { assertNotPeerHrRecord } from "../../lib/peerIsolation";
import { assertSafeUpload } from "../../lib/fileValidation";
import { uploadAvatar } from "../../lib/cloudinary";

/** Avatars are pictures, not documents — narrower than the PDF+image allow-list used for documents. */
const ALLOWED_AVATAR_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function getMe(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");

  const employee = await prisma.employee.findUnique({ where: { id: req.user!.employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  return res.json(serializeEmployee(employee, req.user!, req.user!.role));
}

export async function updateMe(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");
  const { phone } = req.body as { phone?: string };

  const employee = await prisma.employee.update({
    where: { id: req.user!.employeeId },
    data: { phone },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.UPDATE_EMPLOYEE, resourceType: "employee", resourceId: employee.id, ipAddress: req.ip, metadata: { fields: ["phone"] } });

  return res.json(serializeEmployee(employee, req.user!, req.user!.role));
}

export async function uploadMyAvatar(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");

  const file = req.file;
  if (!file) throw new HttpError(400, "No file provided (expected multipart field 'file')");

  // Magic-byte sniffing + extension allow-list — client MIME/name never trusted alone.
  const { mime } = await assertSafeUpload(file.buffer, file.originalname);
  if (!ALLOWED_AVATAR_MIME_TYPES.has(mime)) {
    throw new HttpError(415, "Profile pictures must be PNG, JPEG, or WEBP.");
  }

  const result = await uploadAvatar(file.buffer, req.user!.employeeId);

  const employee = await prisma.employee.update({
    where: { id: req.user!.employeeId },
    data: { avatarUrl: result.secure_url, avatarPublicId: result.public_id },
  });

  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.UPDATE_AVATAR,
    resourceType: "employee",
    resourceId: employee.id,
    ipAddress: req.ip,
  });

  return res.json(serializeEmployee(employee, req.user!, req.user!.role));
}

export async function listEmployees(req: Request, res: Response) {
  const { sectorId, status, search, page, pageSize } = req.query as unknown as {
    sectorId?: string;
    status?: "active" | "on_leave" | "terminated";
    search?: string;
    page: number;
    pageSize: number;
  };

  // Managers can list employees to build their team roster (e.g. to assign a
  // task), but only ever within their own sector — the client-supplied
  // sectorId is ignored for them and the server-known sectorId wins.
  const effectiveSectorId = req.user!.role === "manager" ? req.user!.sectorId : sectorId;

  const where = {
    ...(effectiveSectorId ? { sectorId: effectiveSectorId } : {}),
    ...(status ? { employmentStatus: status } : {}),
    ...(search ? { fullName: { contains: search, mode: "insensitive" as const } } : {}),
  };

  const [total, employees] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.findMany({
      where,
      include: { user: { select: { id: true, role: true, email: true, isActive: true } } },
      orderBy: { fullName: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return res.json({
    total,
    page,
    pageSize,
    data: employees.map((e) => ({
      ...serializeEmployee(e, req.user!, e.user?.role),
      userId: e.user?.id ?? null,
      email: e.user?.email ?? null,
      role: e.user?.role ?? null,
      accountActive: e.user?.isActive ?? null,
    })),
  });
}

export async function getEmployee(req: Request, res: Response) {
  const employee = await prisma.employee.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { id: true, role: true, email: true, isActive: true } } },
  });
  if (!employee) throw new HttpError(404, "Employee not found");

  await recordAudit({ actorId: req.user!.id, action: AuditActions.VIEW_EMPLOYEE, resourceType: "employee", resourceId: employee.id, ipAddress: req.ip });

  return res.json({
    ...serializeEmployee(employee, req.user!, employee.user?.role),
    userId: employee.user?.id ?? null,
    email: employee.user?.email ?? null,
    role: employee.user?.role ?? null,
    accountActive: employee.user?.isActive ?? null,
  });
}

export async function createEmployee(req: Request, res: Response) {
  const { role } = req.body as { role: string };

  // Only an admin may provision an hr_staff/admin account — otherwise an
  // hr_staff caller (allowed to hit this endpoint to onboard employees/
  // managers) could self-escalate by creating a fresh admin or hr_staff user.
  if ((role === "admin" || role === "hr_staff") && req.user!.role !== "admin") {
    throw new HttpError(403, "Only an admin can create hr_staff or admin accounts");
  }

  const { employee, user } = await createEmployeeWithUser(req.body);

  await recordAudit({ actorId: req.user!.id, action: AuditActions.CREATE_EMPLOYEE, resourceType: "employee", resourceId: employee.id, ipAddress: req.ip });

  return res.status(201).json({ ...serializeEmployee(employee, req.user!, user.role), email: user.email, role: user.role });
}

export async function updateEmployee(req: Request, res: Response) {
  const existing = await prisma.employee.findUnique({ where: { id: req.params.id } });
  if (!existing) throw new HttpError(404, "Employee not found");

  await assertNotPeerHrRecord(req, existing.id, "employee record");

  // Explicit allowlist — never spread ...rest into Prisma (mass-assignment).
  const { fullName, nationalId, bankAccountNo, sectorId, managerId, position, employmentStatus, phone } = req.body as {
    fullName?: string;
    nationalId?: string;
    bankAccountNo?: string;
    sectorId?: string;
    managerId?: string | null;
    position?: string;
    employmentStatus?: "active" | "on_leave" | "terminated";
    phone?: string;
  };

  if (sectorId) await assertSectorExists(sectorId);

  const secrets =
    nationalId || bankAccountNo
      ? encryptEmployeeSecrets({
          nationalId: nationalId ?? decryptField(existing.nationalId),
          bankAccountNo: bankAccountNo ?? decryptField(existing.bankAccountNo),
        })
      : {};

  const employee = await prisma.employee.update({
    where: { id: req.params.id },
    data: {
      ...(fullName !== undefined ? { fullName } : {}),
      ...(sectorId !== undefined ? { sectorId } : {}),
      ...(managerId !== undefined ? { managerId } : {}),
      ...(position !== undefined ? { position } : {}),
      ...(employmentStatus !== undefined ? { employmentStatus } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...secrets,
    },
  });

  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.UPDATE_EMPLOYEE,
    resourceType: "employee",
    resourceId: employee.id,
    ipAddress: req.ip,
    metadata: { fields: Object.keys(req.body as object) },
  });

  const targetUser = await prisma.user.findUnique({ where: { employeeId: employee.id }, select: { role: true } });
  return res.json(serializeEmployee(employee, req.user!, targetUser?.role));
}

export async function deactivateEmployee(req: Request, res: Response) {
  const employee = await prisma.employee.findUnique({ where: { id: req.params.id } });
  if (!employee) throw new HttpError(404, "Employee not found");

  await prisma.$transaction([
    prisma.employee.update({ where: { id: employee.id }, data: { employmentStatus: "terminated" } }),
    prisma.user.updateMany({ where: { employeeId: employee.id }, data: { isActive: false } }),
  ]);

  await recordAudit({ actorId: req.user!.id, action: AuditActions.DEACTIVATE_EMPLOYEE, resourceType: "employee", resourceId: employee.id, ipAddress: req.ip });

  return res.status(204).send();
}
