import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { getIo } from "./socket";
import { hrPayrollRoom, sectorRoom, userRoom } from "./rooms";

export interface TaskStatusPayload {
  taskId: string;
  status: string;
  sectorId: string;
  assignedToEmployeeId: string;
  at: string;
}

export interface PayrollStatusPayload {
  batchId: string;
  status: string;
  period?: string;
  at: string;
}

/**
 * Push a task status change only to:
 * - the assignee's personal room (resolved via employee → user)
 * - the task's sector room (managers/employees in that sector)
 *
 * Never emit to hr_payroll or a global broadcast for task events.
 */
export async function emitTaskStatus(payload: {
  taskId: string;
  status: string;
  sectorId: string;
  assignedToEmployeeId: string;
}): Promise<void> {
  const io = getIo();
  if (!io) return;

  const event: TaskStatusPayload = {
    taskId: payload.taskId,
    status: payload.status,
    sectorId: payload.sectorId,
    assignedToEmployeeId: payload.assignedToEmployeeId,
    at: new Date().toISOString(),
  };

  const assigneeUser = await prisma.user.findFirst({
    where: { employeeId: payload.assignedToEmployeeId },
    select: { id: true },
  });

  if (assigneeUser) {
    io.to(userRoom(assigneeUser.id)).emit("task:updated", event);
  }
  io.to(sectorRoom(payload.sectorId)).emit("task:updated", event);

  logger.debug("Emitted task:updated", {
    taskId: payload.taskId,
    sectorId: payload.sectorId,
    assigneeUserId: assigneeUser?.id ?? null,
  });
}

/**
 * Payroll status is HR/admin-only. Emit exclusively to `role:hr_payroll`.
 * Never fan-out to sector or user rooms (salary/disbursement sensitivity).
 */
export function emitPayrollStatus(payload: {
  batchId: string;
  status: string;
  period?: string;
}): void {
  const io = getIo();
  if (!io) return;

  const event: PayrollStatusPayload = {
    batchId: payload.batchId,
    status: payload.status,
    period: payload.period,
    at: new Date().toISOString(),
  };

  io.to(hrPayrollRoom()).emit("payroll:status", event);
  logger.debug("Emitted payroll:status", { batchId: payload.batchId, status: payload.status });
}
