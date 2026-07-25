import { strictObject } from "../../lib/strictSchema";
import { z } from "zod";

export const loginSchema = strictObject({
  email: z.string().email(),
  password: z.string().min(1),
  // Optional at the schema layer — required in the controller once
  // failedLoginCount >= CAPTCHA_AFTER_FAILURES (DB state the schema cannot see).
  captchaToken: z.string().min(1).optional(),
});

export const legacyLoginSchema = strictObject({
  email: z.string().email(),
  password: z.string().min(1),
});

export const mfaVerifySchema = strictObject({
  otp: z.string().length(6).optional(),
  password: z.string().min(1).optional(),
});

export const mfaSetupConfirmSchema = strictObject({
  otp: z.string().length(6),
});

export const forgotPasswordSchema = strictObject({
  email: z.string().email(),
});

export const resetPasswordSchema = strictObject({
  token: z.string().min(20).max(200),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .regex(/[A-Z]/, "Password must include an uppercase letter")
    .regex(/[a-z]/, "Password must include a lowercase letter")
    .regex(/[0-9]/, "Password must include a digit"),
});
