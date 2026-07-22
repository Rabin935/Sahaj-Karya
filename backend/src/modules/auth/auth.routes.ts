import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { loginRateLimitByIp, loginRateLimitByAccount } from "../../middleware/rateLimit";
import { loginSchema, legacyLoginSchema, mfaVerifySchema } from "./auth.schemas";
import * as authController from "./auth.controller";

const router = Router();

router.post("/login", loginRateLimitByIp, loginRateLimitByAccount, validate(loginSchema), asyncHandler(authController.login));
router.post("/legacy-login", validate(legacyLoginSchema), asyncHandler(authController.legacyLogin));
router.post("/refresh", asyncHandler(authController.refresh));
router.post("/logout", requireAuth, asyncHandler(authController.logout));
router.post("/mfa/verify", requireAuth, validate(mfaVerifySchema), asyncHandler(authController.mfaVerify));

export default router;
