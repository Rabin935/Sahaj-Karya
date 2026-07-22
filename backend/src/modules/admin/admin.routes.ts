import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { requireStepUp } from "../../middleware/stepUp";
import { validate } from "../../middleware/validate";
import { updateRoleSchema, auditLogQuerySchema, employeeSearchReportQuerySchema } from "./admin.schemas";
import * as adminController from "./admin.controller";

const router = Router();
router.use(requireAuth, requireRole(["admin"]));

router.patch("/users/:id/role", requireStepUp, validate(updateRoleSchema), asyncHandler(adminController.updateUserRole));
router.get("/audit-logs", validate(auditLogQuerySchema, "query"), asyncHandler(adminController.getAuditLogs));
router.get(
  "/reports/employee-search",
  validate(employeeSearchReportQuerySchema, "query"),
  asyncHandler(adminController.employeeSearchReport)
);
router.get("/config", asyncHandler(adminController.getConfig));

export default router;
