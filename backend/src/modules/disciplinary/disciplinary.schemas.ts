import { z } from "zod";

export const createCaseSchema = z.object({
  employeeId: z.string().uuid(),
  category: z.string().min(1).max(100),
  description: z.string().min(1).max(8000),
});

export const updateCaseSchema = z.object({
  status: z.enum(["open", "investigating", "closed"]).optional(),
  category: z.string().min(1).max(100).optional(),
});
