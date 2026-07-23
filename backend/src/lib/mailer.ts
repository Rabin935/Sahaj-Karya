import fs from "fs";
import path from "path";
import { env } from "../config/env";
import { logger } from "./logger";

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const outboxDir = path.resolve(process.cwd(), process.env.EMAIL_OUTBOX_DIR ?? "./var/outbox");

/**
 * Dev/lab mailer: writes messages to disk (and logs) so password-reset /
 * invite links can be inspected without a real SMTP provider. Production
 * should swap this for SES/SendGrid/etc. while still using buildAppUrl().
 */
export async function sendEmail(message: OutboundEmail): Promise<{ outboxPath?: string }> {
  if (env.isProduction) {
    // Production: do not write plaintext email bodies (reset tokens) to disk.
    // Integrate SES/SendGrid here; log only non-sensitive metadata.
    logger.info("Email dispatch queued", { toDomain: message.to.split("@")[1] ?? "unknown", subject: message.subject });
    return {};
  }

  fs.mkdirSync(outboxDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeTo = message.to.replace(/[^a-z0-9@._+-]/gi, "_");
  const filePath = path.join(outboxDir, `${stamp}_${safeTo}.json`);
  const record = {
    ...message,
    sentAt: new Date().toISOString(),
    appUrl: env.appUrl,
  };
  fs.writeFileSync(filePath, JSON.stringify(record, null, 2), "utf8");
  // Log path only — scrubber redacts token-bearing fields if metadata is attached later.
  logger.info("Email queued to local outbox (dev)", { outbox: path.basename(filePath) });
  return { outboxPath: filePath };
}

export function renderPasswordResetEmail(opts: { to: string; resetLink: string }): OutboundEmail {
  const text = [
    "Sahaj-Karya password reset",
    "",
    "We received a request to reset your password.",
    `Open this link to choose a new password (expires in 15 minutes):`,
    opts.resetLink,
    "",
    "If you did not request this, ignore this email.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html><body>
  <p>Sahaj-Karya password reset</p>
  <p>We received a request to reset your password.</p>
  <p><a href="${opts.resetLink}">Reset your password</a></p>
  <p style="word-break:break-all">${opts.resetLink}</p>
  <p>If you did not request this, ignore this email.</p>
</body></html>`;

  return {
    to: opts.to,
    subject: "Reset your Sahaj-Karya password",
    text,
    html,
  };
}

export function renderInviteEmail(opts: { to: string; inviteLink: string; fullName: string }): OutboundEmail {
  const text = [
    `Welcome to Sahaj-Karya, ${opts.fullName}.`,
    `Accept your invitation: ${opts.inviteLink}`,
  ].join("\n");
  const html = `<!DOCTYPE html><html><body>
  <p>Welcome to Sahaj-Karya, ${opts.fullName}.</p>
  <p><a href="${opts.inviteLink}">Accept invitation</a></p>
  <p style="word-break:break-all">${opts.inviteLink}</p>
</body></html>`;
  return { to: opts.to, subject: "Your Sahaj-Karya invitation", text, html };
}
