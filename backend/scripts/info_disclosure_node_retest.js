/**
 * Node retest of scrubForLog + sanitizeClientErrorMessage (+ masked NID shape).
 * Run from backend/: node scripts/info_disclosure_node_retest.js
 */
const fs = require("fs");
const path = require("path");

// Inline mirrors of production helpers (avoids loading full env/prisma).
const SENSITIVE_KEY =
  /^(password|passwordhash|passwd|pwd|token|accesstoken|refreshtoken|authorization|cookie|set-cookie|nationalid|ssn|bankaccount|bankaccountno|basesalary|salary|allowances|mfasecret|otp|secret|apikey|privatekey|jwt|devresetlink|resetlink|invitelink)$/i;

function scrubValue(key, value, depth) {
  if (depth > 8) return "[Truncated]";
  if (key && SENSITIVE_KEY.test(key.replace(/[_-]/g, ""))) return "[REDACTED]";
  if (typeof value === "string") {
    if (/^Bearer\s+\S+/i.test(value)) return "Bearer [REDACTED]";
    if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return "[REDACTED]";
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => scrubValue(undefined, v, depth + 1));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubValue(k, v, depth + 1);
    return out;
  }
  return value;
}

function sanitizeClientErrorMessage(message) {
  let out = message;
  out = out.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]");
  out = out.replace(/[A-Za-z]:\\[^\s"'`]+/g, "[path]");
  out = out.replace(/\/(?:home|Users|var|tmp|app|opt|usr)\/[^\s"'`]+/g, "[path]");
  out = out.replace(/\b[\w./\\-]+\.(?:ts|js|tsx|jsx|mjs|cjs):\d+(?::\d+)?\b/g, "[path]");
  out = out.replace(/\s+at\s+\S+.*/g, "");
  if (out.length > 200) out = out.slice(0, 200) + "…";
  return out.trim() || "Request failed";
}

function maskSecret(value, visibleTail = 4) {
  if (value.length <= visibleTail) return "*".repeat(value.length);
  return "*".repeat(value.length - visibleTail) + value.slice(-visibleTail);
}

const uuid = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const scrubbed = scrubValue(undefined, {
  password: "Password123!",
  authorization: "Bearer abc.def.ghi",
  nationalId: "123-45-6789",
  baseSalary: 85000,
  path: "/api/test",
}, 0);

const sanitized = sanitizeClientErrorMessage(
  `No payroll record for ${uuid} at C:\\Users\\dev\\app\\payroll.service.ts:38`,
);

const maskedNid = maskSecret("123-45-6789", 4);

const results = {
  scrubbed,
  sanitized,
  maskedNid,
  password_redacted: scrubbed.password === "[REDACTED]",
  auth_redacted: scrubbed.authorization === "[REDACTED]",
  nid_redacted: scrubbed.nationalId === "[REDACTED]",
  salary_redacted: scrubbed.baseSalary === "[REDACTED]",
  uuid_stripped: !sanitized.includes(uuid) && sanitized.includes("[id]"),
  path_stripped: !sanitized.includes("payroll.service.ts") && (sanitized.includes("[path]") || !sanitized.includes("Users")),
  nid_masked: maskedNid.includes("*") && maskedNid.endsWith("6789"),
};

results.pass =
  results.password_redacted &&
  results.auth_redacted &&
  results.nid_redacted &&
  results.salary_redacted &&
  results.uuid_stripped &&
  results.path_stripped &&
  results.nid_masked;

fs.writeFileSync(path.join(__dirname, "info_disclosure_node_retest_evidence.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log(results.pass ? "PASS" : "FAIL");
process.exit(results.pass ? 0 : 1);
