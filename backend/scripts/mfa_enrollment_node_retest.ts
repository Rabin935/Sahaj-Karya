/**
 * Node retest: MFA enrollment state machine using otplib authenticator +
 * encrypt/decrypt (mirrors auth.service init/confirm + verifyStepUpCredential).
 *
 * Run from backend/: npx tsx scripts/mfa_enrollment_node_retest.ts
 */
import fs from "fs";
import path from "path";
import { authenticator } from "otplib";
import { encryptField, decryptField } from "../src/lib/crypto";

const EVIDENCE = path.join(__dirname, "mfa_enrollment_node_retest_evidence.json");

type LabUser = {
  mfaEnabled: boolean;
  mfaSecret: string | null;
  mfaPendingSecret: string | null;
  passwordOk: (pw: string) => boolean;
};

function verifyStepUp(user: LabUser, input: { otp?: string; password?: string }) {
  if (user.mfaEnabled && user.mfaSecret) {
    if (!input.otp) return { ok: false, mode: "totp_required" as const };
    const secret = decryptField(user.mfaSecret);
    return { ok: authenticator.check(input.otp, secret), mode: "totp" as const };
  }
  if (!input.password) return { ok: false, mode: "password_missing" as const };
  return { ok: user.passwordOk(input.password), mode: "password_fallback" as const };
}

async function main() {
  const user: LabUser = {
    mfaEnabled: false,
    mfaSecret: null,
    mfaPendingSecret: null,
    passwordOk: (pw) => pw === "Password123!",
  };

  const before = verifyStepUp(user, { password: "Password123!" });

  // init — pending only
  const secret = authenticator.generateSecret();
  user.mfaPendingSecret = encryptField(secret);
  const stillPassword = verifyStepUp(user, { password: "Password123!" });
  const enabledTooEarly = user.mfaEnabled === false && user.mfaSecret === null;

  // confirm
  const otp = authenticator.generate(secret);
  const pendingPlain = decryptField(user.mfaPendingSecret!);
  if (!authenticator.check(otp, pendingPlain)) {
    throw new Error("confirm OTP invalid");
  }
  user.mfaSecret = user.mfaPendingSecret;
  user.mfaEnabled = true;
  user.mfaPendingSecret = null;

  const afterPassword = verifyStepUp(user, { password: "Password123!" });
  const afterOtp = verifyStepUp(user, { otp: authenticator.generate(secret) });

  const out = {
    before_password_fallback: before,
    init_did_not_enable: enabledTooEarly,
    after_init_password_still_works: stillPassword.ok && stillPassword.mode === "password_fallback",
    after_confirm_password_rejected: afterPassword.ok === false && afterPassword.mode === "totp_required",
    after_confirm_otp_accepted: afterOtp.ok === true && afterOtp.mode === "totp",
  };
  (out as { pass?: boolean }).pass =
    out.before_password_fallback.ok &&
    out.init_did_not_enable &&
    out.after_init_password_still_works &&
    out.after_confirm_password_rejected &&
    out.after_confirm_otp_accepted;

  fs.writeFileSync(EVIDENCE, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log((out as { pass?: boolean }).pass ? "PASS" : "FAIL");
  process.exit((out as { pass?: boolean }).pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
