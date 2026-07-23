/**
 * Node retest: stripInjectionKeys + Zod .strict() + safeJsonReviver.
 * Run from backend/: node scripts/deserialization_node_retest.js
 */
const fs = require("fs");
const path = require("path");
const { z } = require("zod");

const DANGEROUS = new Set(["__proto__", "prototype", "constructor"]);
const INJECTION = /^\$|\./;

function isDangerousKey(key) {
  return DANGEROUS.has(key) || INJECTION.test(key);
}

function safeJsonReviver(key, value) {
  if (key && isDangerousKey(key)) return undefined;
  return value;
}

function stripInjectionKeys(value) {
  if (Array.isArray(value)) return value.map(stripInjectionKeys);
  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    const clean = Object.create(null);
    for (const [k, v] of Object.entries(value)) {
      if (isDangerousKey(k)) continue;
      clean[k] = stripInjectionKeys(v);
    }
    return clean;
  }
  return value;
}

const updateCaseSchema = z
  .object({
    status: z.enum(["open", "investigating", "closed"]).optional(),
    category: z.string().min(1).max(100).optional(),
  })
  .strict();

const raw =
  '{"status":"closed","__proto__":{"polluted":true},"constructor":{"name":"evil"},"filedBy":"attacker","isAdmin":true}';

const parsed = JSON.parse(raw, safeJsonReviver);
const cleaned = stripInjectionKeys(parsed);

let strictRejected = false;
let strictError = null;
try {
  updateCaseSchema.parse({ status: "closed", isAdmin: true, role: "admin" });
} catch (e) {
  strictRejected = true;
  strictError = e.issues ? e.issues.map((i) => i.message).join("; ") : String(e.message);
}

let cleanOk = false;
try {
  const ok = updateCaseSchema.parse(cleaned);
  cleanOk = ok.status === "closed" && !("filedBy" in ok) && !("isAdmin" in ok);
} catch (e) {
  // If reviver already dropped extras that aren't in schema, cleaned may only have status —
  // but filedBy would still be in cleaned if only PP keys dropped. Strict must reject filedBy.
  try {
    updateCaseSchema.parse(cleaned);
  } catch (e2) {
    strictRejected = true;
    // expect rejection because cleaned still has filedBy from mass-assign keys
    cleanOk = !("constructor" in cleaned) && !("__proto__" in cleaned) && "filedBy" in cleaned;
  }
}

// Prefer: cleaned has no PP keys; strict rejects unknown keys including filedBy
const noPp = !Object.prototype.hasOwnProperty.call(cleaned, "__proto__") && !("constructor" in cleaned);
let filedByRejected = false;
try {
  updateCaseSchema.parse(cleaned);
} catch {
  filedByRejected = true;
}

const results = {
  parsed_keys: Object.keys(parsed),
  cleaned_keys: Object.keys(cleaned),
  no_pp_keys: noPp,
  extras_strict_rejected: strictRejected,
  filedBy_strict_rejected: filedByRejected,
  strict_error: strictError,
  pass: noPp && strictRejected && filedByRejected,
};

fs.writeFileSync(path.join(__dirname, "deserialization_node_retest_evidence.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log(results.pass ? "PASS" : "FAIL");
process.exit(results.pass ? 0 : 1);
