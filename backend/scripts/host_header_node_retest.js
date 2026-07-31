/**
 * Node retest: vulnerable Host-based reset URL vs APP_URL-only builder
 * (mirrors backend/src/lib/appUrl.ts).
 *
 * Run: node scripts/host_header_node_retest.js
 */
const fs = require("fs");
const path = require("path");

const APP_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const ATTACKER = "evil-attacker.example";
const token = "lab-token";

function vulnerableFromHost({ host, forwardedHost, proto }) {
  const h = String(forwardedHost || host || "localhost")
    .split(",")[0]
    .trim();
  return `${proto || "http"}://${h}/reset-password?token=${encodeURIComponent(token)}`;
}

function fixedFromAppUrl() {
  const url = new URL("/reset-password", APP_URL + "/");
  url.searchParams.set("token", token);
  return url.toString();
}

const vuln = vulnerableFromHost({
  host: ATTACKER,
  forwardedHost: ATTACKER,
  proto: "https",
});
const fixed = fixedFromAppUrl();

const out = {
  vulnerable_link: vuln,
  vulnerable_points_to_attacker: vuln.includes(ATTACKER),
  fixed_link: fixed,
  fixed_uses_app_url: fixed.startsWith(APP_URL),
  fixed_ignores_attacker_host: !fixed.includes(ATTACKER),
  app_url: APP_URL,
};
out.pass = out.vulnerable_points_to_attacker && out.fixed_uses_app_url && out.fixed_ignores_attacker_host;

fs.writeFileSync(path.join(__dirname, "host_header_node_retest_evidence.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log(out.pass ? "PASS" : "FAIL");
process.exit(out.pass ? 0 : 1);
