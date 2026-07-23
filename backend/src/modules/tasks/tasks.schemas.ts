import { z } from "zod";

export const createTaskSchema = z
  .object({
    title: z.string().min(1),
    description: z.string().max(4000).optional(),
    assignedTo: z.string().uuid(),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
    deadline: z.coerce.date().optional(),
  })
  .strict();

export const submitTaskSchema = z
  .object({
    notes: z.string().max(2000).optional(),
  })
  .strict(); // reject reviewStatus / status smuggling

export const reviewSubmissionSchema = z
  .object({
    reviewStatus: z.enum(["approved", "changes_requested", "rejected"]),
    reviewComment: z.string().max(2000).optional(),
  })
  .strict();
