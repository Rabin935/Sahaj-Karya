import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { createLeaveSchema, leaveDecisionSchema } from "./leave.schemas";
import * as leaveController from "./leave.controller";

const router = Router();
router.use(requireAuth);

router.post("/", validate(createLeaveSchema), asyncHandler(leaveController.createLeaveRequest));
router.get("/me", asyncHandler(leaveController.getMyLeave));
router.get("/team", requireRole(["manager", "hr_staff", "admin"]), asyncHandler(leaveController.getTeamLeave));
router.patch("/:id/decision", requireRole(["manager", "hr_staff", "admin"]), validate(leaveDecisionSchema), asyncHandler(leaveController.decideLeave));

export default router;
