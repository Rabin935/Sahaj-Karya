import { HttpError } from "../middleware/errorHandler";

/**
 * Server-side workflow guards. Callers must never trust client-supplied
 * status / amount fields to skip or invent transitions.
 */

export type LeaveStatus = "pending" | "approved" | "rejected";
export type SubmissionReviewStatus = "pending" | "approved" | "changes_requested" | "rejected";
export type TaskStatus = "pending" | "submitted" | "in_progress" | "approved" | "rejected";
export type PayrollBatchStatus = "draft" | "approved" | "disbursing" | "completed" | "partial_failure";

const LEAVE_DECISIONS = new Set<LeaveStatus>(["approved", "rejected"]);

export function assertLeaveDecisionAllowed(opts: {
  currentStatus: LeaveStatus;
  nextStatus: LeaveStatus;
  leaveEmployeeId: string;
  actorEmployeeId: string | null | undefined;
}) {
  if (!LEAVE_DECISIONS.has(opts.nextStatus)) {
    throw new HttpError(400, "Invalid leave decision");
  }
  if (opts.currentStatus !== "pending") {
    throw new HttpError(
      409,
      `Leave request cannot be decided from status "${opts.currentStatus}"; only pending requests can be approved or rejected`,
    );
  }
  if (opts.actorEmployeeId && opts.leaveEmployeeId === opts.actorEmployeeId) {
    throw new HttpError(403, "You cannot approve or reject your own leave request");
  }
}

const SUBMITTABLE_TASK_STATUSES = new Set<TaskStatus>(["pending", "in_progress", "submitted"]);

export function assertTaskSubmittable(status: TaskStatus) {
  if (!SUBMITTABLE_TASK_STATUSES.has(status)) {
    throw new HttpError(
      409,
      `Task cannot accept a new submission from status "${status}". Terminal tasks must be explicitly reopened.`,
    );
  }
}

export function assertSubmissionReviewAllowed(opts: {
  submissionStatus: SubmissionReviewStatus;
  taskStatus: TaskStatus;
  submittedByEmployeeId: string;
  reviewerEmployeeId: string | null | undefined;
}) {
  if (opts.submissionStatus !== "pending") {
    throw new HttpError(
      409,
      `Submission cannot be reviewed from status "${opts.submissionStatus}"; only pending submissions can be reviewed`,
    );
  }
  if (opts.taskStatus !== "submitted" && opts.taskStatus !== "in_progress") {
    throw new HttpError(
      409,
      `Task is not awaiting review (status "${opts.taskStatus}")`,
    );
  }
  if (opts.reviewerEmployeeId && opts.submittedByEmployeeId === opts.reviewerEmployeeId) {
    throw new HttpError(403, "You cannot review your own task submission");
  }
}

export function assertTaskNotSelfAssigned(assigneeEmployeeId: string, actorEmployeeId: string | null | undefined) {
  if (actorEmployeeId && assigneeEmployeeId === actorEmployeeId) {
    throw new HttpError(403, "Managers cannot assign tasks to themselves");
  }
}

export function assertPayrollApproveAllowed(opts: {
  status: PayrollBatchStatus;
  runByUserId: string;
  approverUserId: string;
}) {
  if (opts.status !== "draft") {
    throw new HttpError(409, `Batch cannot be approved from status ${opts.status}`, {
      publicMessage: "Batch cannot be approved in its current state",
      code: "INVALID_BATCH_TRANSITION",
    });
  }
  if (opts.runByUserId === opts.approverUserId) {
    throw new HttpError(403, "Maker-checker violation: the user who created the draft cannot approve it", {
      publicMessage: "A different user must approve this payroll batch",
      code: "MAKER_CHECKER_VIOLATION",
    });
  }
}

export function assertPayrollDisburseAllowed(opts: {
  status: PayrollBatchStatus;
  runByUserId: string;
  approvedByUserId: string | null | undefined;
  disburserUserId: string;
}) {
  if (opts.status !== "approved" && opts.status !== "partial_failure") {
    throw new HttpError(409, `Batch cannot be disbursed from status ${opts.status}`, {
      publicMessage: "Batch cannot be disbursed in its current state",
      code: "INVALID_BATCH_TRANSITION",
    });
  }
  if (opts.approvedByUserId && opts.approvedByUserId === opts.disburserUserId) {
    throw new HttpError(403, "Maker-checker violation: the approver cannot also disburse the same batch", {
      publicMessage: "A different user must disburse this payroll batch",
      code: "MAKER_CHECKER_VIOLATION",
    });
  }
  // On first disburse from approved, creator must not also pay out.
  if (opts.status === "approved" && opts.runByUserId === opts.disburserUserId) {
    throw new HttpError(403, "Maker-checker violation: the draft creator cannot disburse the batch", {
      publicMessage: "A different user must disburse this payroll batch",
      code: "MAKER_CHECKER_VIOLATION",
    });
  }
}
