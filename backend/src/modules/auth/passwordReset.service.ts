import crypto from "crypto";
import argon2 from "argon2";
import { prisma } from "../../lib/prisma";
import { kvStore } from "../../lib/kvStore";
import { buildPasswordResetLink, buildInviteLink } from "../../lib/appUrl";
import { sendEmail, renderPasswordResetEmail, renderInviteEmail } from "../../lib/mailer";
import { HttpError } from "../../middleware/errorHandler";
import { passwordResetTokenPayloadSchema } from "../../lib/strictSchema";
import { safeJsonReviver } from "../../lib/sanitize";
import { recordAudit, AuditActions } from "../../lib/audit";
import { assertPasswordNotReused, rotatePasswordHash } from "./auth.service";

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

/**
 * Consume a reset token and set a new password.
 * Rejects reuse of the current password or any of the last 5 history hashes (CWE-263).
 */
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

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || !user.isActive) {
    await kvStore.del(resetKey(tokenHash));
    throw new HttpError(400, "Invalid or expired reset token");
  }

  try {
    await assertPasswordNotReused({
      userId: user.id,
      currentPasswordHash: user.passwordHash,
      newPassword,
    });
  } catch (err) {
    if (err instanceof HttpError && err.code === "PASSWORD_REUSE_BLOCKED") {
      await recordAudit({
        actorId: user.id,
        action: AuditActions.PASSWORD_REUSE_BLOCKED,
        resourceType: "user",
        resourceId: user.id,
        metadata: { via: "password_reset" },
      });
    }
    throw err;
  }

  // Single-use token: delete before rotate so concurrent confirms cannot double-apply.
  await kvStore.del(resetKey(tokenHash));
  await rotatePasswordHash(user.id, user.passwordHash, newPassword);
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
