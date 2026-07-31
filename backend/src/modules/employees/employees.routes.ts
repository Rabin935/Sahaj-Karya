import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole, requireOwnershipOrRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { upload } from "../../middleware/upload";
import { prisma } from "../../lib/prisma";
import { createEmployeeSchema, updateEmployeeSchema, updateOwnProfileSchema, listEmployeesQuerySchema } from "./employees.schemas";
import * as employeesController from "./employees.controller";

const router = Router();
router.use(requireAuth);

router.get("/me", asyncHandler(employeesController.getMe));
router.patch("/me", validate(updateOwnProfileSchema), asyncHandler(employeesController.updateMe));
router.post("/me/avatar", upload.single("file"), asyncHandler(employeesController.uploadMyAvatar));

router.get(
  "/",
  requireRole(["manager", "hr_staff", "admin"]),
  validate(listEmployeesQuerySchema, "query"),
  asyncHandler(employeesController.listEmployees)
);

router.get(
  "/:id",
  requireOwnershipOrRole(
    async (req) => {
      const employee = await prisma.employee.findUnique({ where: { id: req.params.id } });
      return employee ? { ownerEmployeeId: employee.id, sectorId: employee.sectorId } : null;
    },
    ["hr_staff", "admin"]
  ),
  asyncHandler(employeesController.getEmployee)
);

router.post("/", requireRole(["hr_staff", "admin"]), validate(createEmployeeSchema), asyncHandler(employeesController.createEmployee));
router.patch("/:id", requireRole(["hr_staff", "admin"]), validate(updateEmployeeSchema), asyncHandler(employeesController.updateEmployee));
router.delete("/:id", requireRole(["admin"]), asyncHandler(employeesController.deactivateEmployee));

export default router;
