import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import * as attendanceController from "./attendance.controller";

const router = Router();
router.use(requireAuth);

router.get("/me", asyncHandler(attendanceController.getMyAttendance));
router.post("/check-in", asyncHandler(attendanceController.checkIn));
router.post("/check-out", asyncHandler(attendanceController.checkOut));
router.get("/team", requireRole(["manager", "hr_staff", "admin"]), asyncHandler(attendanceController.getTeamAttendance));

export default router;
