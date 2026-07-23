import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import {
  loginRateLimitByIp,
  loginRateLimitByAccount,
  refreshRateLimitByIp,
  mfaRateLimitByAccount,
  forgotPasswordRateLimitByIp,
  forgotPasswordRateLimitByEmail,
  resetPasswordRateLimitByIp,
} from "../../middleware/rateLimit";
import { loginSchema, legacyLoginSchema, mfaVerifySchema, forgotPasswordSchema, resetPasswordSchema } from "./auth.schemas";
import * as authController from "./auth.controller";

const router = Router();

router.post("/login", loginRateLimitByIp, loginRateLimitByAccount, validate(loginSchema), asyncHandler(authController.login));
router.post("/legacy-login", loginRateLimitByIp, loginRateLimitByAccount, validate(legacyLoginSchema), asyncHandler(authController.legacyLogin));
router.post("/refresh", refreshRateLimitByIp, asyncHandler(authController.refresh));
router.post("/logout", requireAuth, asyncHandler(authController.logout));
router.post("/mfa/verify", requireAuth, mfaRateLimitByAccount, validate(mfaVerifySchema), asyncHandler(authController.mfaVerify));
router.post(
  "/forgot-password",
  forgotPasswordRateLimitByIp,
  forgotPasswordRateLimitByEmail,
  validate(forgotPasswordSchema),
  asyncHandler(authController.forgotPassword),
);
router.post(
  "/reset-password",
  resetPasswordRateLimitByIp,
  validate(resetPasswordSchema),
  asyncHandler(authController.resetPassword),
);

export default router;
