import { z } from "zod";

export const updateOwnProfileSchema = z.object({
  phone: z.string().min(7).max(20).optional(),
});

export const createEmployeeSchema = z.object({
  fullName: z.string().min(1).max(200),
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(["employee", "manager", "hr_staff", "admin"]).default("employee"),
  nationalId: z.string().min(1).max(64),
  bankAccountNo: z.string().min(1).max(64),
  sectorId: z.string().uuid(),
  managerId: z.string().uuid().optional().nullable(),
  position: z.string().min(1).max(200),
  dateJoined: z.coerce.date(),
  phone: z.string().max(20).optional(),
});

export const updateEmployeeSchema = z.object({
  fullName: z.string().min(1).max(200).optional(),
  nationalId: z.string().min(1).max(64).optional(),
  bankAccountNo: z.string().min(1).max(64).optional(),
  sectorId: z.string().uuid().optional(),
  managerId: z.string().uuid().nullable().optional(),
  position: z.string().min(1).max(200).optional(),
  employmentStatus: z.enum(["active", "on_leave", "terminated"]).optional(),
  phone: z.string().max(20).optional(),
});

export const listEmployeesQuerySchema = z.object({
  sectorId: z.string().uuid().optional(),
  status: z.enum(["active", "on_leave", "terminated"]).optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
