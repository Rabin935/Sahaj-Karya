import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const createTaskSchema = strictObject({
  title: z.string().min(1),
  description: z.string().max(4000).optional(),
  assignedTo: z.string().uuid(),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  deadline: z.coerce.date().optional(),
});

export const submitTaskSchema = strictObject({
  notes: z.string().max(2000).optional(),
});

export const reviewSubmissionSchema = strictObject({
  reviewStatus: z.enum(["approved", "changes_requested", "rejected"]),
  reviewComment: z.string().max(2000).optional(),
});
