import argon2 from "argon2";
import { v4 as uuidv4 } from "uuid";
import { totp } from "otplib";
import { prisma } from "../../lib/prisma";
import { kvStore } from "../../lib/kvStore";
import { decryptField } from "../../lib/crypto";
import { signAccessToken, signRefreshToken, verifyRefreshToken, AccessTokenPayload } from "../../lib/jwt";
import { env } from "../../config/env";
import { HttpError } from "../../middleware/errorHandler";
import type { User, Employee } from "@prisma/client";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
/** After this many recorded failures, subsequent logins require Turnstile. */
export const CAPTCHA_AFTER_FAILURES = 3;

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
    // Reuse of a rotated-out refresh token — revoke the whole session family.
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

export async function verifyStepUpCredential(user: User, input: { otp?: string; password?: string }): Promise<boolean> {
  if (user.mfaEnabled && user.mfaSecret) {
    if (!input.otp) return false;
    const secret = decryptField(user.mfaSecret);
    return totp.check(input.otp, secret);
  }

  if (!input.password) return false;
  return argon2.verify(user.passwordHash, input.password);
}

export const REFRESH_COOKIE_NAME = "refresh_token";

export function refreshCookieOptions() {
  // Refresh tokens are never readable by JS (httpOnly), never sent cross-site
  // (SameSite=strict), and only over TLS in production (Secure).
  // Rotation + reuse detection live in rotateTokenPair() via Redis family/jti.
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "strict" as const,
    path: "/api/auth",
    maxAge: env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  };
}
