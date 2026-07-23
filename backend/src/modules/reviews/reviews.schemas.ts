import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const createReviewSchema = strictObject({
  employeeId: z.string().uuid(),
  period: z.string().min(1).max(50),
  rating: z.number().int().min(1).max(5),
  comments: z.string().max(4000).optional(),
});
