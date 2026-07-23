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
