/**
 * Retest: (1) exhaustive private/reserved IP range coverage for
 * isPrivateOrReservedIp — every range named in the audit brief (169.254.x.x,
 * 10.x, 127.x) plus the rest of RFC 1918 / RFC 6890, and IPv6 equivalents
 * including IPv4-mapped addresses; (2) the payroll gateway module's own
 * allow-list check succeeds for the real configured gateway host and fails
 * closed if that config is ever pointed at a private address.
 *
 * Run: npx tsx scripts/ssrf_node_retest.ts
 */
import fs from "fs";
import path from "path";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/db";

async function main() {
  const out: Record<string, unknown> = {};

  const { isPrivateOrReservedIp, validateOutboundUrlShape, OutboundUrlRejectedError } = await import("../src/lib/safeOutboundFetch");

  // ---- exhaustive IP-range table -----------------------------------------
  const mustBeBlocked: Record<string, string> = {
    "10.x (RFC1918)": "10.1.2.3",
    "172.16-31.x (RFC1918)": "172.20.5.5",
    "192.168.x (RFC1918)": "192.168.1.1",
    "127.x (loopback)": "127.0.0.1",
    "169.254.x.x (link-local / cloud metadata)": "169.254.169.254",
    "0.x (this network)": "0.0.0.0",
    "100.64.x (CGNAT)": "100.64.0.1",
    "192.0.2.x (TEST-NET-1)": "192.0.2.55",
    "198.18.x (benchmark)": "198.18.0.1",
    "198.51.100.x (TEST-NET-2)": "198.51.100.1",
    "203.0.113.x (TEST-NET-3)": "203.0.113.1",
    "224.x (multicast)": "224.0.0.1",
    "240.x (reserved)": "240.0.0.1",
    "255.255.255.255 (broadcast)": "255.255.255.255",
    "::1 (IPv6 loopback)": "::1",
    ":: (IPv6 unspecified)": "::",
    "fc00::/7 (IPv6 unique-local)": "fd12:3456:789a::1",
    "fe80::/10 (IPv6 link-local)": "fe80::1",
    "::ffff:127.0.0.1 (IPv4-mapped loopback)": "::ffff:127.0.0.1",
    "::ffff:169.254.169.254 (IPv4-mapped link-local)": "::ffff:169.254.169.254",
  };
  const mustBeAllowed: Record<string, string> = {
    "public IPv4 (documented example: 93.184.x anycast)": "93.184.216.34",
    "public IPv6 (2001:4860:4860::8888, Google DNS)": "2001:4860:4860::8888",
  };

  const blockedResults: Record<string, boolean> = {};
  for (const [label, ip] of Object.entries(mustBeBlocked)) blockedResults[label] = isPrivateOrReservedIp(ip);
  const allowedResults: Record<string, boolean> = {};
  for (const [label, ip] of Object.entries(mustBeAllowed)) allowedResults[label] = isPrivateOrReservedIp(ip);

  out.ip_range_check = {
    all_reserved_ranges_correctly_blocked: Object.values(blockedResults).every(Boolean),
    all_public_ips_correctly_allowed: Object.values(allowedResults).every((blocked) => blocked === false),
    blocked_detail: blockedResults,
    allowed_detail: allowedResults,
  };

  // ---- gateway module wiring ----------------------------------------------
  const gatewaySrc = fs.readFileSync(path.join(__dirname, "..", "src", "modules", "payroll", "gateway.service.ts"), "utf8");
  out.source_check = {
    gateway_service_imports_validateOutboundUrlShape: /validateOutboundUrlShape/.test(gatewaySrc),
    gateway_service_never_accepts_url_from_params: !/params\.(url|callbackUrl|gatewayUrl)/.test(gatewaySrc),
  };

  const { env } = await import("../src/config/env");
  let gatewayConfigOk = false;
  let gatewayConfigError: string | undefined;
  try {
    validateOutboundUrlShape(env.paymentGatewayBaseUrl, env.paymentGatewayAllowedHosts);
    gatewayConfigOk = true;
  } catch (err) {
    gatewayConfigError = err instanceof Error ? err.message : String(err);
  }
  out.gateway_base_url_check = {
    configured_url: env.paymentGatewayBaseUrl,
    allow_list: env.paymentGatewayAllowedHosts,
    passes_validation: gatewayConfigOk,
    error: gatewayConfigError,
  };

  // A misconfigured gateway base URL (env pointed at an internal address —
  // e.g. an operator fat-fingering a value, or a compromised config store)
  // must fail closed rather than silently start sending disbursement calls
  // to a private address.
  let misconfigRejected = false;
  try {
    validateOutboundUrlShape("https://169.254.169.254/latest/meta-data/", env.paymentGatewayAllowedHosts);
  } catch (err) {
    misconfigRejected = err instanceof OutboundUrlRejectedError;
  }
  out.gateway_misconfiguration_to_metadata_ip_rejected = misconfigRejected;
  // Note: this call validates shape+allow-list only (no DNS/network I/O) —
  // the full resolve-and-pin behavior against a raw IP literal is exercised
  // live in ssrf_demo.ts's "raw_private_ip" case.

  out.pass = Boolean(
    (out.ip_range_check as any).all_reserved_ranges_correctly_blocked &&
      (out.ip_range_check as any).all_public_ips_correctly_allowed &&
      (out.source_check as any).gateway_service_imports_validateOutboundUrlShape &&
      (out.source_check as any).gateway_service_never_accepts_url_from_params &&
      (out.gateway_base_url_check as any).passes_validation &&
      out.gateway_misconfiguration_to_metadata_ip_rejected
  );

  fs.writeFileSync(path.join(__dirname, "ssrf_node_retest_evidence.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(out.pass ? "PASS" : "FAIL");
  process.exit(out.pass ? 0 : 1);
}

main().catch((err) => {
  console.error("SSRF retest failed:", err);
  process.exit(1);
});
