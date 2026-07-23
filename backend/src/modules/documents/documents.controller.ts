import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { assertSafeUpload } from "../../lib/fileValidation";
import { buildStorageKey, saveFile, signDownloadToken } from "../../lib/storage";

export async function uploadDocument(req: Request, res: Response) {
  const file = req.file;
  if (!file) throw new HttpError(400, "No file provided (expected multipart field 'file')");

  const { employeeId, docType } = req.body as { employeeId?: string; docType: string };
  const targetEmployeeId = employeeId ?? req.user!.employeeId;

  if (!targetEmployeeId) throw new HttpError(400, "employeeId is required");

  const isSelf = targetEmployeeId === req.user!.employeeId;
  const isHrOrAdmin = req.user!.role === "hr_staff" || req.user!.role === "admin";
  if (!isSelf && !isHrOrAdmin) {
    throw new HttpError(403, "You can only upload documents for yourself");
  }

  const employee = await prisma.employee.findUnique({ where: { id: targetEmployeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  // Magic-byte sniffing + extension allow-list — client MIME/name never trusted alone.
  const { mime, safeOriginalName } = await assertSafeUpload(file.buffer, file.originalname);

  const storageKey = buildStorageKey();
  await saveFile(storageKey, file.buffer);

  const document = await prisma.document.create({
    data: {
      employeeId: targetEmployeeId,
      docType: docType as never,
      storageKey,
      originalName: safeOriginalName,
      mimeType: mime,
      sizeBytes: file.size,
      uploadedBy: req.user!.id,
      isVerified: false,
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.UPLOAD_DOCUMENT, resourceType: "document", resourceId: document.id, ipAddress: req.ip });

  // Do not return a direct filesystem path — clients must mint a signed URL.
  return res.status(201).json({ id: document.id, docType: document.docType, isVerified: document.isVerified });
}

export async function listDocuments(req: Request, res: Response) {
  const { employeeId, docType, isVerified } = req.query as { employeeId?: string; docType?: string; isVerified?: boolean };
  const isHrOrAdmin = req.user!.role === "hr_staff" || req.user!.role === "admin";

  let targetEmployeeId = employeeId;
  if (targetEmployeeId) {
    if (targetEmployeeId !== req.user!.employeeId && !isHrOrAdmin) {
      throw new HttpError(403, "You can only view your own documents");
    }
  } else if (!isHrOrAdmin) {
    // Non-HR/Admin callers without an explicit employeeId only ever see their own documents.
    if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");
    targetEmployeeId = req.user!.employeeId;
  }
  // HR/Admin with no employeeId filter see documents across all employees (verification queue).

  const documents = await prisma.document.findMany({
    where: {
      ...(targetEmployeeId ? { employeeId: targetEmployeeId } : {}),
      ...(docType ? { docType: docType as never } : {}),
      ...(isVerified !== undefined ? { isVerified } : {}),
    },
    include: { employee: { select: { id: true, fullName: true } } },
    orderBy: { createdAt: "desc" },
  });

  return res.json(documents.map(serializeDocument));
}

function serializeDocument<T extends { storageKey: string }>(doc: T) {
  // storageKey is an internal object id — never expose it in list/verify responses.
  const { storageKey: _omit, ...safe } = doc;
  return safe;
}

export async function getSignedUrl(req: Request, res: Response) {
  // requireOwnershipOrRole has already authorized access to this document by this point.
  const document = await prisma.document.findUnique({ where: { id: req.params.id } });
  if (!document) throw new HttpError(404, "Document not found");

  const { token, expiresInSeconds } = signDownloadToken({
    storageKey: document.storageKey,
    resourceType: "document",
    resourceId: document.id,
    mimeType: document.mimeType,
    downloadName: document.originalName,
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.GENERATE_SIGNED_URL, resourceType: "document", resourceId: document.id, ipAddress: req.ip });

  return res.json({ url: `/api/files/${token}`, expiresInSeconds });
}

export async function verifyDocument(req: Request, res: Response) {
  const document = await prisma.document.findUnique({ where: { id: req.params.id } });
  if (!document) throw new HttpError(404, "Document not found");

  const updated = await prisma.document.update({ where: { id: document.id }, data: { isVerified: true } });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.VERIFY_DOCUMENT, resourceType: "document", resourceId: document.id, ipAddress: req.ip });

  return res.json(serializeDocument(updated));
}
