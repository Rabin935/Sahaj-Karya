import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { logger } from "./logger";

export interface AuditEntry {
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Append-only audit trail. Never let an audit-write failure block the
 * request that triggered it — log and swallow instead.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        ipAddress: entry.ipAddress ?? null,
        metadata: (entry.metadata as Prisma.InputJsonValue) ?? undefined,
      },
    });
  } catch (err) {
    logger.error(`Failed to write audit log for action=${entry.action}: ${(err as Error).message}`);
  }
}

export const AuditActions = {
  LOGIN_SUCCESS: "LOGIN_SUCCESS",
  LOGIN_FAILURE: "LOGIN_FAILURE",
  LOGOUT: "LOGOUT",
  TOKEN_REFRESH: "TOKEN_REFRESH",
  TOKEN_REUSE_DETECTED: "TOKEN_REUSE_DETECTED",
  MFA_VERIFIED: "MFA_VERIFIED",
  MFA_ENABLED: "MFA_ENABLED",
  MFA_DISABLED: "MFA_DISABLED",
  ACCOUNT_LOCKED: "ACCOUNT_LOCKED",
  CAPTCHA_FAILURE: "CAPTCHA_FAILURE",
  HUMAN_CHECK_FAILED: "HUMAN_CHECK_FAILED",
  VIEW_SALARY: "VIEW_SALARY",
  UPDATE_SALARY: "UPDATE_SALARY",
  RUN_PAYROLL: "RUN_PAYROLL",
  APPROVE_PAYROLL: "APPROVE_PAYROLL",
  DISBURSE_PAYROLL: "DISBURSE_PAYROLL",
  PAYMENT_PROCESSED: "PAYMENT_PROCESSED",
  UPDATE_ROLE: "UPDATE_ROLE",
  CREATE_EMPLOYEE: "CREATE_EMPLOYEE",
  UPDATE_EMPLOYEE: "UPDATE_EMPLOYEE",
  UPDATE_AVATAR: "UPDATE_AVATAR",
  DEACTIVATE_EMPLOYEE: "DEACTIVATE_EMPLOYEE",
  VIEW_EMPLOYEE: "VIEW_EMPLOYEE",
  FILE_DISCIPLINARY_CASE: "FILE_DISCIPLINARY_CASE",
  VIEW_DISCIPLINARY_CASE: "VIEW_DISCIPLINARY_CASE",
  UPDATE_DISCIPLINARY_CASE: "UPDATE_DISCIPLINARY_CASE",
  UPLOAD_DOCUMENT: "UPLOAD_DOCUMENT",
  GENERATE_SIGNED_URL: "GENERATE_SIGNED_URL",
  VERIFY_DOCUMENT: "VERIFY_DOCUMENT",
  CREATE_TASK: "CREATE_TASK",
  SUBMIT_TASK: "SUBMIT_TASK",
  REVIEW_TASK_SUBMISSION: "REVIEW_TASK_SUBMISSION",
  LEAVE_DECISION: "LEAVE_DECISION",
  CREATE_REVIEW: "CREATE_REVIEW",
  PASSWORD_RESET_REQUESTED: "PASSWORD_RESET_REQUESTED",
  PASSWORD_RESET_COMPLETED: "PASSWORD_RESET_COMPLETED",
  PASSWORD_REUSE_BLOCKED: "PASSWORD_REUSE_BLOCKED",
} as const;
