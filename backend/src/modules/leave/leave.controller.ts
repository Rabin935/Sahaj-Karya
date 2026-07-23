import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { sanitizePlainText } from "../../lib/sanitize";
import { assertLeaveDecisionAllowed, type LeaveStatus } from "../../lib/workflow";

export async function createLeaveRequest(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(400, "Only employees with a linked profile can request leave");

  // Explicit allow-list — never take status/approvedBy from the client body.
  const { type, startDate, endDate, reason } = req.body as { type: string; startDate: Date; endDate: Date; reason?: string };
  if (endDate < startDate) throw new HttpError(400, "endDate cannot be before startDate");

  const leave = await prisma.leaveRequest.create({
    data: {
      employeeId: req.user!.employeeId,
      type: type as never,
      startDate,
      endDate,
      reason: reason ? sanitizePlainText(reason) : undefined,
      status: "pending",
      approvedBy: null,
    },
  });

  return res.status(201).json(leave);
}

export async function getMyLeave(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");
  const leaves = await prisma.leaveRequest.findMany({ where: { employeeId: req.user!.employeeId }, orderBy: { createdAt: "desc" } });
  return res.json(leaves);
}

export async function getTeamLeave(req: Request, res: Response) {
  const isHrOrAdmin = req.user!.role === "hr_staff" || req.user!.role === "admin";

  if (!isHrOrAdmin) {
    const sectorId = req.user!.sectorId;
    if (!sectorId) throw new HttpError(400, "No sector associated with this account");
    const leaves = await prisma.leaveRequest.findMany({
      where: { employee: { sectorId } },
      include: { employee: { select: { fullName: true, id: true } } },
      orderBy: { createdAt: "desc" },
    });
    return res.json(leaves);
  }

  const leaves = await prisma.leaveRequest.findMany({
    include: { employee: { select: { fullName: true, id: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json(leaves);
}

export async function decideLeave(req: Request, res: Response) {
  const { status } = req.body as { status: "approved" | "rejected" };

  const leave = await prisma.leaveRequest.findUnique({ where: { id: req.params.id }, include: { employee: true } });
  if (!leave) throw new HttpError(404, "Leave request not found");

  if (req.user!.role === "manager" && leave.employee.sectorId !== req.user!.sectorId) {
    throw new HttpError(403, "You can only decide on leave requests within your own sector");
  }

  assertLeaveDecisionAllowed({
    currentStatus: leave.status as LeaveStatus,
    nextStatus: status,
    leaveEmployeeId: leave.employeeId,
    actorEmployeeId: req.user!.employeeId,
  });

  // Conditional update enforces pending-only at the DB layer (TOCTOU-safe).
  const updated = await prisma.leaveRequest.updateMany({
    where: { id: leave.id, status: "pending" },
    data: { status, approvedBy: req.user!.id },
  });
  if (updated.count !== 1) {
    throw new HttpError(409, "Leave request is no longer pending");
  }

  const fresh = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: leave.id } });

  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.LEAVE_DECISION,
    resourceType: "leave_request",
    resourceId: leave.id,
    ipAddress: req.ip,
    metadata: { status, previousStatus: leave.status },
  });

  return res.json(fresh);
}
