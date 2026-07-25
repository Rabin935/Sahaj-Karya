/**
 * Node retest: argon2 reuse checks + passwordExpired helper.
 * Run: npx tsx scripts/password_reuse_node_retest.ts
 */
import fs from "fs";
import path from "path";
import argon2 from "argon2";
import { passwordExpired, PASSWORD_MAX_AGE_DAYS } from "../src/modules/auth/auth.service";

const EVIDENCE = path.join(__dirname, "password_reuse_node_retest_evidence.json");

async function matchesAny(hashes: string[], password: string): Promise<boolean> {
  for (const h of hashes) {
    if (await argon2.verify(h, password)) return true;
  }
  return false;
}

async function main() {
  const current = "CompromisedPass1!";
  const next = "BrandNewPass99!";
  const currentHash = await argon2.hash(current, { type: argon2.argon2id });
  const olderHash = await argon2.hash("EvenOlderPass1!", { type: argon2.argon2id });

  const reuseCurrent = await matchesAny([currentHash, olderHash], current);
  const reuseBlockedNew = await matchesAny([currentHash, olderHash], next);

  const expiredNull = passwordExpired({ passwordChangedAt: null });
  const expiredOld = passwordExpired({
    passwordChangedAt: new Date(Date.now() - (PASSWORD_MAX_AGE_DAYS + 1) * 86400000),
  });
  const fresh = passwordExpired({ passwordChangedAt: new Date() });

  const out = {
    reuse_of_current_detected: reuseCurrent,
    new_password_not_in_history: reuseBlockedNew === false,
    password_expired_null: expiredNull,
    password_expired_old: expiredOld,
    password_fresh_ok: fresh === false,
    pass: false as boolean,
  };
  out.pass =
    out.reuse_of_current_detected &&
    out.new_password_not_in_history &&
    out.password_expired_null &&
    out.password_expired_old &&
    out.password_fresh_ok;

  fs.writeFileSync(EVIDENCE, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(out.pass ? "PASS" : "FAIL");
  process.exit(out.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
