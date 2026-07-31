import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const createLeaveSchema = strictObject({
  type: z.enum(["sick", "annual", "unpaid", "other"]),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  reason: z.string().max(1000).optional(),
});

export const leaveDecisionSchema = strictObject({
  status: z.enum(["approved", "rejected"]),
});
