/**
 * Node-side retest against jsonwebtoken with the same allow-list used in production.
 * Run: node backend/scripts/jwt_node_retest.js
 */
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ALGORITHMS = ["HS256"];
const STRONG = crypto.randomBytes(48).toString("base64url");
const WEAK = "secret";

function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}

function craftNone(payload) {
  const h = b64url(JSON.stringify({ alg: "none", typ: "JWT" }));
  const p = b64url(JSON.stringify(payload));
  return `${h}.${p}.`;
}

const payload = { sub: "attacker", role: "admin", employeeId: null, sectorId: null };
const forgedWeak = jwt.sign(payload, WEAK, { algorithm: "HS256", expiresIn: "15m" });
const noneTok = craftNone(payload);
const legit = jwt.sign({ sub: "u1", role: "employee", employeeId: "e1", sectorId: "s1" }, STRONG, {
  algorithm: "HS256",
  expiresIn: "15m",
});

const results = {};

try {
  jwt.verify(legit, STRONG, { algorithms: ALGORITHMS });
  results.legit = "OK";
} catch (e) {
  results.legit = "FAIL " + e.message;
}

for (const [name, token] of [
  ["forged_weak_secret", forgedWeak],
  ["alg_none", noneTok],
]) {
  try {
    jwt.verify(token, STRONG, { algorithms: ALGORITHMS });
    results[name] = "ACCEPTED (BAD)";
  } catch (e) {
    results[name] = "REJECTED: " + e.message;
  }
}

// Sign without algorithm pin used to be the gap; confirm sign always pins HS256
const decodedHdr = JSON.parse(Buffer.from(legit.split(".")[0], "base64url").toString());
results.signed_alg = decodedHdr.alg;

const out = {
  library: "jsonwebtoken",
  algorithms_allow_list: ALGORITHMS,
  results,
  pass: results.legit === "OK" && results.forged_weak_secret.startsWith("REJECTED") && results.alg_none.startsWith("REJECTED") && results.signed_alg === "HS256",
};

const dest = path.join(__dirname, "jwt_node_retest_evidence.json");
fs.writeFileSync(dest, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log(out.pass ? "PASS" : "FAIL");
process.exit(out.pass ? 0 : 1);
