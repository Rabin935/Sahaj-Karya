import { z } from "zod";

export const createReviewSchema = z.object({
  employeeId: z.string().uuid(),
  period: z.string().min(1).max(50),
  rating: z.number().int().min(1).max(5),
  comments: z.string().max(4000).optional(),
});
