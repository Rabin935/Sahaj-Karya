import crypto from "crypto";
import argon2 from "argon2";
import { prisma } from "../../lib/prisma";
import { kvStore } from "../../lib/kvStore";
import { buildPasswordResetLink, buildInviteLink } from "../../lib/appUrl";
import { sendEmail, renderPasswordResetEmail, renderInviteEmail } from "../../lib/mailer";
import { HttpError } from "../../middleware/errorHandler";
import { passwordResetTokenPayloadSchema } from "../../lib/strictSchema";
import { safeJsonReviver } from "../../lib/sanitize";

const RESET_TTL_SECONDS = 15 * 60;
const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;

function resetKey(tokenHash: string) {
  return `password-reset:${tokenHash}`;
}

function inviteKey(tokenHash: string) {
  return `invite:${tokenHash}`;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Always returns a generic success message to avoid email enumeration.
 * Reset links are built only from APP_URL — never from the request Host.
 */
export async function requestPasswordReset(email: string): Promise<{ resetLink?: string; outboxPath?: string }> {
  const normalized = email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email: normalized } });

  if (!user || !user.isActive) {
    return {};
  }

  const token = newToken();
  const tokenHash = hashToken(token);
  await kvStore.set(resetKey(tokenHash), JSON.stringify({ userId: user.id, email: user.email }), RESET_TTL_SECONDS);

  const resetLink = buildPasswordResetLink(token);
  const { outboxPath } = await sendEmail(renderPasswordResetEmail({ to: user.email, resetLink }));

  // In non-production, return the link so lab demos can capture evidence without SMTP.
  if (process.env.NODE_ENV === "production") {
    return { outboxPath };
  }
  return { resetLink, outboxPath };
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  const tokenHash = hashToken(token);
  const raw = await kvStore.get(resetKey(tokenHash));
  if (!raw) {
    throw new HttpError(400, "Invalid or expired reset token");
  }

  let payload: { userId: string; email: string };
  try {
    const parsed = JSON.parse(raw, safeJsonReviver);
    payload = passwordResetTokenPayloadSchema.parse(parsed);
  } catch {
    throw new HttpError(400, "Invalid or expired reset token");
  }

  const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  await prisma.user.update({
    where: { id: payload.userId },
    data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
  });
  await kvStore.del(resetKey(tokenHash));
}

/**
 * Invitation link for newly provisioned accounts — also APP_URL-only.
 * Used by HR onboarding helpers / demos; not required for Host-header fix itself.
 */
export async function issueInviteEmail(opts: { email: string; fullName: string; userId: string }) {
  const token = newToken();
  const tokenHash = hashToken(token);
  await kvStore.set(
    inviteKey(tokenHash),
    JSON.stringify({ userId: opts.userId, email: opts.email }),
    INVITE_TTL_SECONDS,
  );
  const inviteLink = buildInviteLink(token);
  const { outboxPath } = await sendEmail(
    renderInviteEmail({ to: opts.email, inviteLink, fullName: opts.fullName }),
  );
  return { inviteLink, outboxPath };
}
