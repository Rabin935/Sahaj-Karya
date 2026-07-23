import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const createSectorSchema = strictObject({
  name: z.string().min(1).max(100),
  headManagerId: z.string().uuid().optional().nullable(),
});

export const updateSectorSchema = strictObject({
  name: z.string().min(1).max(100).optional(),
  headManagerId: z.string().uuid().nullable().optional(),
});
