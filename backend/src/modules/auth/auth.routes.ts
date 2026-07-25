import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireStepUp } from "../../middleware/stepUp";
import { validate } from "../../middleware/validate";
import {
  loginRateLimitByIp,
  loginRateLimitByAccount,
  refreshRateLimitByIp,
  mfaRateLimitByAccount,
  mfaSetupRateLimitByAccount,
  forgotPasswordRateLimitByIp,
  forgotPasswordRateLimitByEmail,
  resetPasswordRateLimitByIp,
} from "../../middleware/rateLimit";
import {
  loginSchema,
  legacyLoginSchema,
  mfaVerifySchema,
  mfaSetupConfirmSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "./auth.schemas";
import * as authController from "./auth.controller";

const router = Router();

/*
 * AUDIT — MFA enrollment gap (fixed by /mfa/setup/*):
 * User.mfaSecret / mfaEnabled existed and mfaVerify() checked TOTP when enabled,
 * but nothing ever wrote those fields. Standard enrollment must be:
 *   generate secret → show QR + manual key → user confirms with one live OTP →
 *   only then set mfaEnabled=true (never enable on secret generation alone).
 */

router.post("/login", loginRateLimitByIp, loginRateLimitByAccount, validate(loginSchema), asyncHandler(authController.login));
router.post("/legacy-login", loginRateLimitByIp, loginRateLimitByAccount, validate(legacyLoginSchema), asyncHandler(authController.legacyLogin));
router.post("/refresh", refreshRateLimitByIp, asyncHandler(authController.refresh));
router.post("/logout", requireAuth, asyncHandler(authController.logout));
router.post("/mfa/verify", requireAuth, mfaRateLimitByAccount, validate(mfaVerifySchema), asyncHandler(authController.mfaVerify));
router.post(
  "/mfa/setup/init",
  requireAuth,
  mfaSetupRateLimitByAccount,
  asyncHandler(authController.mfaSetupInit),
);
router.post(
  "/mfa/setup/confirm",
  requireAuth,
  mfaSetupRateLimitByAccount,
  validate(mfaSetupConfirmSchema),
  asyncHandler(authController.mfaSetupConfirm),
);
router.post("/mfa/disable", requireAuth, requireStepUp, asyncHandler(authController.mfaDisable));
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
