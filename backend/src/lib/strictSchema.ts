import { z, ZodRawShape } from "zod";

/**
 * Request-body / query objects must reject unexpected keys (mass-assignment /
 * prototype-pollution defense). Use this instead of bare z.object(...).
 */
export function strictObject<T extends ZodRawShape>(shape: T) {
  return z.object(shape).strict();
}

/** After JSON.parse of server-stored blobs — never trust shape by cast alone. */
export const passwordResetTokenPayloadSchema = strictObject({
  userId: z.string().uuid(),
  email: z.string().email(),
});

export const inviteTokenPayloadSchema = strictObject({
  userId: z.string().uuid(),
  email: z.string().email(),
});
