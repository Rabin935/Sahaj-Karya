import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { sanitizePlainText } from "../../lib/sanitize";
import { assertSafeUpload, sniffStoredUpload } from "../../lib/fileValidation";
import { buildStorageKey, saveFile, readFile, signDownloadToken } from "../../lib/storage";

export async function createTask(req: Request, res: Response) {
  const { title, description, assignedTo, priority, deadline } = req.body as {
    title: string;
    description?: string;
    assignedTo: string;
    priority: "low" | "medium" | "high";
    deadline?: Date;
  };

  const employee = await prisma.employee.findUnique({ where: { id: assignedTo } });
  if (!employee) throw new HttpError(404, "Assignee not found");
  if (employee.sectorId !== req.user!.sectorId) {
    throw new HttpError(403, "You can only assign tasks to employees in your own sector");
  }

  const task = await prisma.task.create({
    data: {
      title,
      description,
      sectorId: employee.sectorId,
      assignedBy: req.user!.id,
      assignedTo,
      priority,
      deadline,
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.CREATE_TASK, resourceType: "task", resourceId: task.id, ipAddress: req.ip });

  return res.status(201).json(task);
}

export async function getMyTasks(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");
  const tasks = await prisma.task.findMany({
    where: { assignedTo: req.user!.employeeId },
    include: { submissions: true },
    orderBy: { createdAt: "desc" },
  });
  return res.json(tasks);
}

export async function getSectorTasks(req: Request, res: Response) {
  if (!req.user!.sectorId) throw new HttpError(400, "No sector associated with this account");
  const tasks = await prisma.task.findMany({
    where: { sectorId: req.user!.sectorId },
    include: { submissions: true, assignedToEmployee: { select: { fullName: true, id: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json(tasks);
}

export async function submitTask(req: Request, res: Response) {
  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task) throw new HttpError(404, "Task not found");

  if (task.assignedTo !== req.user!.employeeId) {
    throw new HttpError(403, "You can only submit deliverables for tasks assigned to you");
  }

  const { notes } = req.body as { notes?: string };

  let fileStorageKey: string | undefined;
  if (req.file) {
    await assertSafeUpload(req.file.buffer, req.file.originalname);
    fileStorageKey = buildStorageKey();
    await saveFile(fileStorageKey, req.file.buffer);
  }

  const submission = await prisma.taskSubmission.create({
    data: {
      taskId: task.id,
      submittedBy: req.user!.employeeId!,
      fileStorageKey,
      notes: notes ? sanitizePlainText(notes) : undefined,
    },
  });

  await prisma.task.update({ where: { id: task.id }, data: { status: "submitted" } });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.SUBMIT_TASK, resourceType: "task_submission", resourceId: submission.id, ipAddress: req.ip });

  return res.status(201).json(submission);
}

export async function reviewSubmission(req: Request, res: Response) {
  const submission = await prisma.taskSubmission.findUnique({ where: { id: req.params.subId }, include: { task: true } });
  if (!submission || submission.taskId !== req.params.id) throw new HttpError(404, "Submission not found");

  if (submission.task.sectorId !== req.user!.sectorId) {
    throw new HttpError(403, "You can only review submissions within your own sector");
  }

  const { reviewStatus, reviewComment } = req.body as { reviewStatus: "approved" | "changes_requested" | "rejected"; reviewComment?: string };

  const updated = await prisma.taskSubmission.update({
    where: { id: submission.id },
    data: {
      reviewStatus,
      reviewComment: reviewComment ? sanitizePlainText(reviewComment) : undefined,
      reviewedBy: req.user!.id,
    },
  });

  const taskStatus = reviewStatus === "approved" ? "approved" : reviewStatus === "rejected" ? "rejected" : "in_progress";
  await prisma.task.update({ where: { id: submission.taskId }, data: { status: taskStatus } });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.REVIEW_TASK_SUBMISSION, resourceType: "task_submission", resourceId: submission.id, ipAddress: req.ip, metadata: { reviewStatus } });

  return res.json(updated);
}

/**
 * After ownership/role authorization, mint a short-lived signed URL.
 * Bytes are never streamed here — clients fetch /api/files/:token.
 */
export async function getSubmissionFile(req: Request, res: Response) {
  const submission = await prisma.taskSubmission.findUnique({ where: { id: req.params.subId }, include: { task: true } });
  if (!submission || submission.taskId !== req.params.id || !submission.fileStorageKey) {
    throw new HttpError(404, "File not found");
  }

  const isOwner = submission.submittedBy === req.user!.employeeId;
  const isSectorManager = req.user!.role === "manager" && submission.task.sectorId === req.user!.sectorId;
  const isHrOrAdmin = req.user!.role === "hr_staff" || req.user!.role === "admin";

  if (!isOwner && !isSectorManager && !isHrOrAdmin) {
    throw new HttpError(403, "You do not have permission to access this file");
  }

  const buffer = await readFile(submission.fileStorageKey);
  const safe = await sniffStoredUpload(buffer);

  const { token, expiresInSeconds } = signDownloadToken({
    storageKey: submission.fileStorageKey,
    resourceType: "task_submission",
    resourceId: submission.id,
    mimeType: safe.mime,
    downloadName: safe.safeOriginalName,
  });

  return res.json({ url: `/api/files/${token}`, expiresInSeconds });
}
