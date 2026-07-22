import { z } from "zod";

export const updateRoleSchema = z.object({
  role: z.enum(["employee", "manager", "hr_staff", "admin"]),
});

export const auditLogQuerySchema = z.object({
  actorId: z.string().uuid().optional(),
  action: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
