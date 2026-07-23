import { z } from "zod";

export const createSectorSchema = z.object({
  name: z.string().min(1).max(100),
  headManagerId: z.string().uuid().optional().nullable(),
});

export const updateSectorSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  headManagerId: z.string().uuid().nullable().optional(),
});
