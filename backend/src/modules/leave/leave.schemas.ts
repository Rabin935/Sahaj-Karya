import { z } from "zod";

export const createLeaveSchema = z
  .object({
    type: z.enum(["sick", "annual", "unpaid", "other"]),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    reason: z.string().max(1000).optional(),
  })
  .strict(); // reject status / approvedBy smuggling in the body

export const leaveDecisionSchema = z
  .object({
    status: z.enum(["approved", "rejected"]),
  })
  .strict();
