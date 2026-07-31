import argon2 from "argon2";
import { v4 as uuidv4 } from "uuid";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { prisma } from "../../lib/prisma";
import { kvStore } from "../../lib/kvStore";
import { decryptField, encryptField } from "../../lib/crypto";
import { signAccessToken, signRefreshToken, verifyRefreshToken, AccessTokenPayload } from "../../lib/jwt";
import { env } from "../../config/env";
import { HttpError } from "../../middleware/errorHandler";
import type { User, Employee } from "@prisma/client";

const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_MINUTES = 15;
/** After this many recorded failures, subsequent logins require Turnstile. */
export const CAPTCHA_AFTER_FAILURES = 3;

/** Password must be rotated at least every 90 days (null changed-at counts as expired). */
export const PASSWORD_MAX_AGE_DAYS = 90;
/** How many prior password hashes to retain and reject on reset. */
export const PASSWORD_HISTORY_LIMIT = 5;

const MFA_ISSUER = "Sahaj-Karya";

type UserWithEmployee = User & { employee: Employee | null };

function refreshFamilyKey(familyId: string) {
  return `refresh:family:${familyId}`;
}

export function toAccessPayload(user: UserWithEmployee): AccessTokenPayload {
  return {
    sub: user.id,
    role: user.role,
    employeeId: user.employeeId,
    sectorId: user.employee?.sectorId ?? null,
  };
}

export async function issueTokenPair(user: UserWithEmployee) {
  const familyId = uuidv4();
  const jti = uuidv4();

  await kvStore.set(refreshFamilyKey(familyId), jti, env.jwtRefreshTtlDays * 24 * 60 * 60);

  const accessToken = signAccessToken(toAccessPayload(user));
  const refreshToken = signRefreshToken({ sub: user.id, familyId, jti });

  return { accessToken, refreshToken };
}

export async function rotateTokenPair(refreshToken: string) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new HttpError(401, "Invalid or expired refresh token");
  }

  const storedJti = await kvStore.get(refreshFamilyKey(payload.familyId));

  if (!storedJti) {
    throw new HttpError(401, "Session expired, please log in again");
  }

  if (storedJti !== payload.jti) {
    await kvStore.del(refreshFamilyKey(payload.familyId));
    throw new HttpError(401, "Session invalidated due to token reuse detection. Please log in again.");
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: { employee: true } });
  if (!user || !user.isActive) {
    await kvStore.del(refreshFamilyKey(payload.familyId));
    throw new HttpError(401, "Account is not available");
  }

  const newJti = uuidv4();
  await kvStore.set(refreshFamilyKey(payload.familyId), newJti, env.jwtRefreshTtlDays * 24 * 60 * 60);

  const accessToken = signAccessToken(toAccessPayload(user));
  const newRefreshToken = signRefreshToken({ sub: user.id, familyId: payload.familyId, jti: newJti });

  return { accessToken, refreshToken: newRefreshToken, user };
}

export async function revokeRefreshToken(refreshToken: string) {
  try {
    const payload = verifyRefreshToken(refreshToken);
    await kvStore.del(refreshFamilyKey(payload.familyId));
  } catch {
    // token already invalid/expired — nothing to revoke
  }
}

export async function findUserByEmail(email: string): Promise<UserWithEmployee | null> {
  return prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { employee: true } });
}

export async function findUserById(id: string): Promise<UserWithEmployee | null> {
  return prisma.user.findUnique({ where: { id }, include: { employee: true } });
}

export async function verifyPassword(user: User, password: string): Promise<boolean> {
  return argon2.verify(user.passwordHash, password);
}

export async function registerFailedAttempt(user: User): Promise<{ locked: boolean }> {
  const failedCount = user.failedLoginCount + 1;

  if (failedCount >= MAX_FAILED_ATTEMPTS) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
      },
    });
    return { locked: true };
  }

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: failedCount } });
  return { locked: false };
}

export async function registerSuccessfulLogin(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
}

export function isLocked(user: User): boolean {
  return Boolean(user.lockedUntil && user.lockedUntil.getTime() > Date.now());
}

export function passwordExpired(user: Pick<User, "passwordChangedAt">): boolean {
  if (!user.passwordChangedAt) return true;
  const ageMs = Date.now() - user.passwordChangedAt.getTime();
  return ageMs > PASSWORD_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Reject newPassword if it matches the live hash or any of the last N history hashes.
 */
export async function assertPasswordNotReused(opts: {
  userId: string;
  currentPasswordHash: string;
  newPassword: string;
}): Promise<void> {
  const history = await prisma.passwordHistory.findMany({
    where: { userId: opts.userId },
    orderBy: { createdAt: "desc" },
    take: PASSWORD_HISTORY_LIMIT,
    select: { passwordHash: true },
  });
  const candidates = [opts.currentPasswordHash, ...history.map((h) => h.passwordHash)];
  for (const hash of candidates) {
    if (await argon2.verify(hash, opts.newPassword)) {
      throw new HttpError(400, "You cannot reuse a recent password. Choose a different one.", {
        publicMessage: "You cannot reuse a recent password. Choose a different one.",
        code: "PASSWORD_REUSE_BLOCKED",
      });
    }
  }
}

/**
 * Rotate password: archive previous hash, set new hash + passwordChangedAt, prune history.
 */
export async function rotatePasswordHash(userId: string, previousHash: string, newPassword: string): Promise<void> {
  const newHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  await prisma.$transaction(async (tx) => {
    await tx.passwordHistory.create({
      data: { userId, passwordHash: previousHash },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash: newHash,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    const keep = await tx.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: PASSWORD_HISTORY_LIMIT,
      select: { id: true },
    });
    const keepIds = keep.map((r) => r.id);
    await tx.passwordHistory.deleteMany({
      where: { userId, id: { notIn: keepIds } },
    });
  });
}

export async function verifyStepUpCredential(
  user: User,
  input: { otp?: string; password?: string },
): Promise<boolean> {
  if (user.mfaEnabled && user.mfaSecret) {
    if (!input.otp) return false;
    const secret = decryptField(user.mfaSecret);
    return authenticator.check(input.otp, secret);
  }

  if (!input.password) return false;
  return argon2.verify(user.passwordHash, input.password);
}

/**
 * MFA enrollment — standard flow (never enable on secret generation alone):
 * 1) init: generate secret → encrypt into mfaPendingSecret → return QR + manual key
 * 2) confirm: user proves one live OTP against pending secret → then copy to
 *    mfaSecret and set mfaEnabled=true
 */
export async function initMfaSetup(userId: string, email: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new HttpError(404, "User not found");
  if (user.mfaEnabled) {
    throw new HttpError(409, "MFA is already enabled", {
      publicMessage: "MFA is already enabled",
      code: "MFA_ALREADY_ENABLED",
    });
  }

  const secret = authenticator.generateSecret();
  const pendingEncrypted = encryptField(secret);
  await prisma.user.update({
    where: { id: userId },
    data: { mfaPendingSecret: pendingEncrypted },
  });

  const otpauthUrl = authenticator.keyuri(email, MFA_ISSUER, secret);
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

  return {
    qrCodeDataUrl,
    manualEntryKey: secret,
    otpauthUrl,
  };
}

export async function confirmMfaSetup(userId: string, otp: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new HttpError(404, "User not found");
  if (user.mfaEnabled) {
    throw new HttpError(409, "MFA is already enabled", {
      publicMessage: "MFA is already enabled",
      code: "MFA_ALREADY_ENABLED",
    });
  }
  if (!user.mfaPendingSecret) {
    throw new HttpError(400, "No MFA setup in progress. Call /mfa/setup/init first.", {
      publicMessage: "No MFA setup in progress",
      code: "MFA_SETUP_NOT_STARTED",
    });
  }

  const pending = decryptField(user.mfaPendingSecret);
  const valid = authenticator.check(otp, pending);
  if (!valid) {
    throw new HttpError(401, "Invalid OTP", {
      publicMessage: "Invalid OTP",
      code: "MFA_OTP_INVALID",
    });
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaSecret: user.mfaPendingSecret,
      mfaEnabled: true,
      mfaPendingSecret: null,
    },
  });

  return { mfaEnabled: true };
}

export async function disableMfa(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new HttpError(404, "User not found");
  if (!user.mfaEnabled) {
    throw new HttpError(409, "MFA is not enabled", {
      publicMessage: "MFA is not enabled",
      code: "MFA_NOT_ENABLED",
    });
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaEnabled: false,
      mfaSecret: null,
      mfaPendingSecret: null,
    },
  });

  return { mfaEnabled: false };
}

export const REFRESH_COOKIE_NAME = "refresh_token";

export function refreshCookieOptions() {
  // Refresh tokens are never readable by JS (httpOnly), only over TLS in
  // production (Secure), and never sent on a cross-SITE request (SameSite=
  // lax blocks that) — but the frontend and API run on different PORTS (and,
  // for the VM dev setup, a bare LAN IP rather than a hostname), which is a
  // same-site-different-origin fetch, not a cross-site one. SameSite=strict
  // is unreliable for exactly this shape of request in some browsers; Lax
  // still blocks the cross-site cases SameSite exists to prevent (CSRF via
  // a third-party site), so it's the right tradeoff here, not a weakening.
  // Rotation + reuse detection live in rotateTokenPair() via Redis family/jti.
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax" as const,
    path: "/api/auth",
    maxAge: env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  };
}
