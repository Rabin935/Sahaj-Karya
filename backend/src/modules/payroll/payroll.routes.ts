import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole, requireOwnershipOrRole } from "../../middleware/rbac";
import { requireStepUp } from "../../middleware/stepUp";
import { validate } from "../../middleware/validate";
import { prisma } from "../../lib/prisma";
import {
  updateSalarySchema,
  createBatchSchema,
  paySchema,
  payAllSchema,
  previewQuerySchema,
  overviewQuerySchema,
  transactionsQuerySchema,
} from "./payroll.schemas";
import * as payrollController from "./payroll.controller";
import * as payController from "./pay.controller";

const router = Router();
router.use(requireAuth);

// --- static/specific routes first ---
router.get("/me", asyncHandler(payrollController.getMyPayroll));

router.post("/batches", requireRole(["hr_staff", "admin"]), requireStepUp, validate(createBatchSchema), asyncHandler(payrollController.createBatch));
router.get("/batches", requireRole(["hr_staff", "admin"]), asyncHandler(payrollController.listBatches));
router.get("/batches/:id", requireRole(["hr_staff", "admin"]), asyncHandler(payrollController.getBatch));
router.post("/batches/:id/approve", requireRole(["hr_staff", "admin"]), requireStepUp, asyncHandler(payrollController.approveBatchHandler));
router.post("/batches/:id/disburse", requireRole(["hr_staff", "admin"]), requireStepUp, asyncHandler(payrollController.disburseBatchHandler));

// --- new single-actor pay flow (unified Managers/Employees table) ---
router.get("/overview", requireRole(["hr_staff", "admin"]), validate(overviewQuerySchema, "query"), asyncHandler(payrollController.getOverview));
router.get("/preview", requireRole(["hr_staff", "admin"]), validate(previewQuerySchema, "query"), asyncHandler(payController.preview));
router.get("/transactions", requireRole(["hr_staff", "admin"]), validate(transactionsQuerySchema, "query"), asyncHandler(payrollController.listTransactionHistory));
router.post("/pay", requireRole(["hr_staff", "admin"]), requireStepUp, validate(paySchema), asyncHandler(payController.pay));
router.post("/pay-all", requireRole(["hr_staff", "admin"]), requireStepUp, validate(payAllSchema), asyncHandler(payController.payAll));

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
