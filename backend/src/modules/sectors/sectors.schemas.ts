import { z } from "zod";

export const createSectorSchema = z.object({
  name: z.string().min(1),
  headManagerId: z.string().uuid().optional().nullable(),
});

export const updateSectorSchema = z.object({
  name: z.string().min(1).optional(),
  headManagerId: z.string().uuid().nullable().optional(),
});
