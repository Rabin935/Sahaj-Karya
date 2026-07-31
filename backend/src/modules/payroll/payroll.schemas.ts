import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const updateSalarySchema = strictObject({
  baseSalary: z.number().positive(),
  allowances: z.number().min(0).default(0),
  taxBracket: z.string().min(1),
  effectiveFrom: z.coerce.date().optional(),
});

export const createBatchSchema = strictObject({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "period must be in YYYY-MM format"),
});

export const webhookSchema = strictObject({
  transactionId: z.string().uuid(),
  status: z.enum(["success", "failed"]),
  gatewayRefId: z.string().min(1),
  signature: z.string().min(1),
});

const periodField = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "period must be in YYYY-MM format");

export const paySchema = strictObject({
  employeeId: z.string().uuid(),
  period: periodField,
});

export const payAllSchema = strictObject({
  period: periodField,
});

export const previewQuerySchema = strictObject({
  employeeId: z.string().uuid(),
  period: periodField,
});

export const overviewQuerySchema = strictObject({
  period: periodField,
});

export const transactionsQuerySchema = strictObject({
  employeeId: z.string().uuid().optional(),
  status: z.enum(["pending", "success", "failed"]).optional(),
  period: periodField.optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
