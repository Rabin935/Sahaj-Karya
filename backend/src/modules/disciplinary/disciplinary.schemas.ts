import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const createCaseSchema = strictObject({
  employeeId: z.string().uuid(),
  category: z.string().min(1).max(100),
  description: z.string().min(1).max(8000),
});

export const updateCaseSchema = strictObject({
  status: z.enum(["open", "investigating", "closed"]).optional(),
  category: z.string().min(1).max(100).optional(),
});
