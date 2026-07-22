import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { createCaseSchema, updateCaseSchema } from "./disciplinary.schemas";
import * as disciplinaryController from "./disciplinary.controller";

const router = Router();
router.use(requireAuth, requireRole(["hr_staff", "admin"]));

router.post("/", validate(createCaseSchema), asyncHandler(disciplinaryController.createCase));
router.get("/:employeeId", asyncHandler(disciplinaryController.getCasesForEmployee));
router.patch("/:id", validate(updateCaseSchema), asyncHandler(disciplinaryController.updateCase));

export default router;
