import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const updateRoleSchema = strictObject({
  role: z.enum(["employee", "manager", "hr_staff", "admin"]),
});

export const auditLogQuerySchema = strictObject({
  actorId: z.string().uuid().optional(),
  action: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const employeeSearchReportQuerySchema = strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z\s.'-]+$/, "Name may only contain letters, spaces, apostrophes, hyphens, and periods"),
});
