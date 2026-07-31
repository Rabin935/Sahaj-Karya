import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { recordAudit, AuditActions } from "../../lib/audit";
import { HttpError } from "../../middleware/errorHandler";
import { signStepUpToken } from "../../middleware/stepUp";
import { getAppOrigin } from "../../lib/appUrl";
import { verifyTurnstileToken } from "../../lib/turnstile";
import { requestPasswordReset, confirmPasswordReset } from "./passwordReset.service";
import { createHumanCheckChallenge, verifyHumanCheckChallenge } from "../../lib/humanCheck";
import {
  findUserByEmail,
  findUserById,
  verifyPassword,
  isLocked,
  registerFailedAttempt,
  registerSuccessfulLogin,
  issueTokenPair,
  rotateTokenPair,
  revokeRefreshToken,
  verifyStepUpCredential,
  initMfaSetup,
  confirmMfaSetup,
  disableMfa,
  passwordExpired,
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  CAPTCHA_AFTER_FAILURES,
} from "./auth.service";

function publicUser(user: { id: string; email: string; role: string; employeeId: string | null }) {
  return { id: user.id, email: user.email, role: user.role, employeeId: user.employeeId };
}

/**
 * Login. Rate-limit + lockout alone do not stop distributed credential stuffing
 * (many IPs × many accounts, each under per-bucket ceilings). After
 * CAPTCHA_AFTER_FAILURES failed attempts on an account, Turnstile is required
 * before password verification.
 */
export async function login(req: Request, res: Response) {
  const { email, password, captchaToken } = req.body as {
    email: string;
    password: string;
    captchaToken?: string;
  };

  const user = await findUserByEmail(email);

  // Constant-shaped response whether the account exists or not, to avoid user enumeration.
  if (!user || !user.isActive) {
    await recordAudit({ actorId: null, action: AuditActions.LOGIN_FAILURE, resourceType: "user", metadata: { email }, ipAddress: req.ip });
    throw new HttpError(401, "Invalid email or password");
  }

  if (isLocked(user)) {
    await recordAudit({ actorId: user.id, action: AuditActions.LOGIN_FAILURE, resourceType: "user", resourceId: user.id, metadata: { reason: "locked" }, ipAddress: req.ip });
    throw new HttpError(423, "Account temporarily locked due to repeated failed login attempts. Try again later.");
  }

  if (user.failedLoginCount >= CAPTCHA_AFTER_FAILURES) {
    if (!captchaToken) {
      throw new HttpError(400, "CAPTCHA required", {
        publicMessage: "CAPTCHA required",
        code: "CAPTCHA_REQUIRED",
      });
    }
    const captcha = await verifyTurnstileToken(captchaToken, req.ip);
    if (!captcha.success) {
      await recordAudit({
        actorId: user.id,
        action: AuditActions.CAPTCHA_FAILURE,
        resourceType: "user",
        resourceId: user.id,
        ipAddress: req.ip,
        metadata: { errorCodes: captcha.errorCodes ?? [] },
      });
      throw new HttpError(400, "CAPTCHA verification failed", {
        publicMessage: "CAPTCHA verification failed",
        code: "CAPTCHA_FAILURE",
      });
    }
  }

  const validPassword = await verifyPassword(user, password);
  if (!validPassword) {
    const { locked } = await registerFailedAttempt(user);
    const nextFailCount = locked ? CAPTCHA_AFTER_FAILURES : user.failedLoginCount + 1;
    await recordAudit({
      actorId: user.id,
      action: locked ? AuditActions.ACCOUNT_LOCKED : AuditActions.LOGIN_FAILURE,
      resourceType: "user",
      resourceId: user.id,
      ipAddress: req.ip,
    });
    throw new HttpError(401, "Invalid email or password", {
      code: !locked && nextFailCount >= CAPTCHA_AFTER_FAILURES ? "CAPTCHA_REQUIRED" : undefined,
    });
  }

  if (passwordExpired(user)) {
    await recordAudit({
      actorId: user.id,
      action: AuditActions.LOGIN_FAILURE,
      resourceType: "user",
      resourceId: user.id,
      metadata: { reason: "password_expired" },
      ipAddress: req.ip,
    });
    // Credentials are valid but rotation is required — do not issue tokens.
    return res.json({ requiresPasswordReset: true });
  }

  // Credentials are valid — hold off on issuing tokens until the visible
  // "select the matching icon" human check is solved (see humanCheckVerify).
  const challenge = await createHumanCheckChallenge(user.id);
  return res.json({
    requiresHumanCheck: true,
    challengeId: challenge.challengeId,
    targetIcon: challenge.targetIcon,
    options: challenge.options,
  });
}

/**
 * Second step of login: the client submits which icon it clicked. The
 * challenge is single-use and already bound to a userId server-side (set
 * when the challenge was issued in login()), so this endpoint never trusts
 * a client-supplied user identifier — only the opaque challengeId.
 */
export async function humanCheckVerify(req: Request, res: Response) {
  const { challengeId, selectedIcon } = req.body as { challengeId: string; selectedIcon: string };

  const { valid, userId } = await verifyHumanCheckChallenge(challengeId, selectedIcon);
  if (!valid || !userId) {
    if (userId) {
      await recordAudit({ actorId: userId, action: AuditActions.HUMAN_CHECK_FAILED, resourceType: "user", resourceId: userId, ipAddress: req.ip });
    }
    throw new HttpError(401, "That wasn't quite right. Please try again.", { code: "HUMAN_CHECK_FAILED" });
  }

  const user = await findUserById(userId);
  if (!user || !user.isActive) {
    throw new HttpError(401, "Account is not available");
  }

  await registerSuccessfulLogin(user.id);
  const { accessToken, refreshToken } = await issueTokenPair(user);

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
  await recordAudit({ actorId: user.id, action: AuditActions.LOGIN_SUCCESS, resourceType: "user", resourceId: user.id, ipAddress: req.ip });

  return res.json({ accessToken, user: publicUser(user) });
}

export async function refresh(req: Request, res: Response) {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!token) throw new HttpError(401, "No refresh token provided");

  try {
    const { accessToken, refreshToken, user } = await rotateTokenPair(token);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
    await recordAudit({ actorId: user.id, action: AuditActions.TOKEN_REFRESH, resourceType: "user", resourceId: user.id, ipAddress: req.ip });
    return res.json({ accessToken, user: publicUser(user) });
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/auth" });
    if (err instanceof HttpError && err.message.includes("reuse")) {
      await recordAudit({ actorId: null, action: AuditActions.TOKEN_REUSE_DETECTED, resourceType: "user", ipAddress: req.ip });
    }
    throw err;
  }
}

export async function logout(req: Request, res: Response) {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (token) {
    await revokeRefreshToken(token);
  }
  res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/auth" });
  await recordAudit({ actorId: req.user?.id ?? null, action: AuditActions.LOGOUT, resourceType: "user", resourceId: req.user?.id, ipAddress: req.ip });
  return res.status(204).send();
}

/**
 * Phase 1 of the two-step verification used by the payroll "Pay" flow:
 * verify the credential (password, or OTP if MFA is enabled) but withhold
 * the stepUpToken — issuing it is gated on the human-check captcha in
 * stepUpCaptchaConfirm below. Reuses the same single-use challenge primitive
 * as login's human-check, just bound to the already-authenticated caller
 * instead of a pending login.
 */
export async function stepUpPasswordInit(req: Request, res: Response) {
  const { otp, password } = req.body as { otp?: string; password?: string };

  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new HttpError(404, "User not found");

  const valid = await verifyStepUpCredential(user, { otp, password });
  if (!valid) {
    await recordAudit({ actorId: user.id, action: "STEP_UP_FAILURE", resourceType: "user", resourceId: user.id, ipAddress: req.ip });
    throw new HttpError(401, "Verification failed");
  }

  const challenge = await createHumanCheckChallenge(user.id);
  return res.json(challenge);
}

/** Phase 2: burn the captcha challenge and, only on success, mint the stepUpToken. */
export async function stepUpCaptchaConfirm(req: Request, res: Response) {
  const { challengeId, selectedIcon } = req.body as { challengeId: string; selectedIcon: string };

  const { valid, userId } = await verifyHumanCheckChallenge(challengeId, selectedIcon);
  // The challenge is bound to whoever passed the credential check in phase 1 —
  // never trust a challengeId that happens to belong to a different caller.
  if (!valid || userId !== req.user!.id) {
    await recordAudit({ actorId: req.user!.id, action: AuditActions.HUMAN_CHECK_FAILED, resourceType: "user", resourceId: req.user!.id, ipAddress: req.ip });
    throw new HttpError(401, "That wasn't quite right. Please try again.", { code: "HUMAN_CHECK_FAILED" });
  }

  const stepUpToken = signStepUpToken(req.user!.id);
  await recordAudit({ actorId: req.user!.id, action: AuditActions.MFA_VERIFIED, resourceType: "user", resourceId: req.user!.id, ipAddress: req.ip });
  return res.json({ stepUpToken, expiresInSeconds: 300 });
}

export async function mfaVerify(req: Request, res: Response) {
  const { otp, password } = req.body as { otp?: string; password?: string };

  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new HttpError(404, "User not found");

  const valid = await verifyStepUpCredential(user, { otp, password });
  if (!valid) {
    await recordAudit({ actorId: user.id, action: "STEP_UP_FAILURE", resourceType: "user", resourceId: user.id, ipAddress: req.ip });
    throw new HttpError(401, "Verification failed");
  }

  const stepUpToken = signStepUpToken(user.id);
  await recordAudit({ actorId: user.id, action: AuditActions.MFA_VERIFIED, resourceType: "user", resourceId: user.id, ipAddress: req.ip });

  return res.json({ stepUpToken, expiresInSeconds: 300 });
}

/**
 * Start MFA enrollment: generate secret → store encrypted pending only.
 * Does NOT set mfaEnabled (user must confirm with a live OTP first).
 */
export async function mfaSetupInit(req: Request, res: Response) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new HttpError(404, "User not found");

  const result = await initMfaSetup(user.id, user.email);
  await recordAudit({
    actorId: user.id,
    action: "MFA_SETUP_INIT",
    resourceType: "user",
    resourceId: user.id,
    ipAddress: req.ip,
  });
  return res.json(result);
}

/** Confirm enrollment with one live OTP, then flip mfaEnabled. */
export async function mfaSetupConfirm(req: Request, res: Response) {
  const { otp } = req.body as { otp: string };
  const result = await confirmMfaSetup(req.user!.id, otp);
  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.MFA_ENABLED,
    resourceType: "user",
    resourceId: req.user!.id,
    ipAddress: req.ip,
  });
  return res.json(result);
}

/** Disable MFA — requires fresh step-up (password or OTP). */
export async function mfaDisable(req: Request, res: Response) {
  const result = await disableMfa(req.user!.id);
  await recordAudit({
    actorId: req.user!.id,
    action: AuditActions.MFA_DISABLED,
    resourceType: "user",
    resourceId: req.user!.id,
    ipAddress: req.ip,
  });
  return res.json(result);
}

/**
 * Password-reset request. The emailed link is built from APP_URL only —
 * Host / X-Forwarded-Host from this request are intentionally ignored.
 */
export async function forgotPassword(req: Request, res: Response) {
  const { email } = req.body as { email: string };
  const result = await requestPasswordReset(email);

  await recordAudit({
    actorId: null,
    action: AuditActions.PASSWORD_RESET_REQUESTED,
    resourceType: "user",
    metadata: {
      email: email.toLowerCase(),
      // Prove we did not trust the request Host when minting the link.
      requestHost: req.headers.host ?? null,
      requestForwardedHost: req.headers["x-forwarded-host"] ?? null,
      appUrlUsed: getAppOrigin(),
    },
    ipAddress: req.ip,
  });

  // Generic response — do not reveal whether the account exists.
  const body: Record<string, unknown> = {
    message: "If an account exists for that email, a reset link has been sent.",
  };
  if (result.resetLink) {
    body.devResetLink = result.resetLink;
    body.devOutboxPath = result.outboxPath;
  }
  return res.json(body);
}

export async function resetPassword(req: Request, res: Response) {
  const { token, password } = req.body as { token: string; password: string };
  await confirmPasswordReset(token, password);
  await recordAudit({
    actorId: null,
    action: AuditActions.PASSWORD_RESET_COMPLETED,
    resourceType: "user",
    ipAddress: req.ip,
  });
  return res.json({ message: "Password updated. You can log in with your new password." });
}

