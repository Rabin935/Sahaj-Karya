import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole, requireOwnershipOrRole } from "../../middleware/rbac";
import { requireStepUp } from "../../middleware/stepUp";
import { validate } from "../../middleware/validate";
import { prisma } from "../../lib/prisma";
import { updateSalarySchema, createBatchSchema } from "./payroll.schemas";
import * as payrollController from "./payroll.controller";

const router = Router();
router.use(requireAuth);

// --- static/specific routes first ---
router.get("/me", asyncHandler(payrollController.getMyPayroll));

router.post("/batches", requireRole(["hr_staff", "admin"]), requireStepUp, validate(createBatchSchema), asyncHandler(payrollController.createBatch));
router.get("/batches", requireRole(["hr_staff", "admin"]), asyncHandler(payrollController.listBatches));
router.get("/batches/:id", requireRole(["hr_staff", "admin"]), asyncHandler(payrollController.getBatch));
router.post("/batches/:id/approve", requireRole(["hr_staff", "admin"]), requireStepUp, asyncHandler(payrollController.approveBatchHandler));
router.post("/batches/:id/disburse", requireRole(["hr_staff", "admin"]), requireStepUp, asyncHandler(payrollController.disburseBatchHandler));

router.get(
  "/transactions/:id",
  requireOwnershipOrRole(
    async (req) => {
      const txn = await prisma.payrollTransaction.findUnique({ where: { id: req.params.id } });
      return txn ? { ownerEmployeeId: txn.employeeId } : null;
    },
    ["hr_staff", "admin"],
    { allowManagerBySector: false }
  ),
  asyncHandler(payrollController.getTransaction)
);

// --- dynamic :employeeId routes last ---
router.get("/:employeeId", requireRole(["hr_staff", "admin"]), asyncHandler(payrollController.getEmployeeSalary));
router.patch("/:employeeId", requireRole(["hr_staff", "admin"]), requireStepUp, validate(updateSalarySchema), asyncHandler(payrollController.updateSalary));

export default router;
