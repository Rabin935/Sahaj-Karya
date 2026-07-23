import { z } from "zod";

export const updateSalarySchema = z.object({
  baseSalary: z.number().positive(),
  allowances: z.number().min(0).default(0),
  taxBracket: z.string().min(1),
  effectiveFrom: z.coerce.date().optional(),
});

export const createBatchSchema = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "period must be in YYYY-MM format"),
  })
  .strict(); // reject client-supplied amounts / status / line items

export const webhookSchema = z.object({
  transactionId: z.string().uuid(),
  status: z.enum(["success", "failed"]),
  gatewayRefId: z.string().min(1),
  signature: z.string().min(1),
});
