/**
 * Plain-fetch retest against the real, hardened app — precise, raw
 * Access-Control-* header inspection. Node's `fetch()` does not implement
 * the Same-Origin Policy at all (it has no concept of "cross-origin"), so it
 * happily returns whatever the server sent regardless of CORS headers —
 * which is exactly what makes it the right tool here: it lets us read the
 * server's raw response headers directly, unfiltered by a browser, to
 * verify precisely what the CORS policy does and does not expose to each
 * kind of caller. (backend/scripts/cors_demo.ts is the companion real-
 * browser demo that answers "can the untrusted page's own JS read this",
 * which does require real SOP/CORS enforcement.)
 *
 * Run: npx tsx scripts/cors_node_retest.ts
 */
import fs from "fs";
import path from "path";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/db";

const PORT = 4004;
const LEGIT_ORIGIN = "http://localhost:3000";
const UNTRUSTED_ORIGIN = "http://evil.example";

async function preflight(origin: string) {
  const res = await fetch(`http://localhost:${PORT}/api/employees/me`, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization",
    },
  });
  return {
    status: res.status,
    allowOrigin: res.headers.get("access-control-allow-origin"),
    allowCredentials: res.headers.get("access-control-allow-credentials"),
    vary: res.headers.get("vary"),
  };
}

async function actualRequest(origin: string | null) {
  const headers: Record<string, string> = { Authorization: "Bearer not-a-real-token" };
  if (origin) headers.Origin = origin;
  const res = await fetch(`http://localhost:${PORT}/api/employees/me`, { headers });
  return {
    status: res.status,
    allowOrigin: res.headers.get("access-control-allow-origin"),
    allowCredentials: res.headers.get("access-control-allow-credentials"),
  };
}

async function main() {
  const out: Record<string, unknown> = {};

  // ---- static source checks -------------------------------------------
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "src", "app.ts"), "utf8");
  const corsOptionsSrc = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "corsOptions.ts"), "utf8");
  out.source_check = {
    app_ts_uses_corsOptions: /cors\(corsOptions\)/.test(appSrc),
    no_hardcoded_wildcard_or_reflect_true_in_corsOptions: !/origin:\s*(true|["']\*["'])/.test(corsOptionsSrc),
    corsOptions_sets_credentials_true: /credentials:\s*true/.test(corsOptionsSrc),
  };

  // ---- live checks against the real app ---------------------------------
  const { app } = await import("../src/app");
  const server = app.listen(PORT);

  try {
    out.preflight_legit_origin = await preflight(LEGIT_ORIGIN);
    out.preflight_untrusted_origin = await preflight(UNTRUSTED_ORIGIN);
    out.actual_request_legit_origin = await actualRequest(LEGIT_ORIGIN);
    out.actual_request_untrusted_origin = await actualRequest(UNTRUSTED_ORIGIN);
    out.actual_request_no_origin = await actualRequest(null);
  } finally {
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  }

  const legitPre = out.preflight_legit_origin as any;
  const untrustedPre = out.preflight_untrusted_origin as any;
  const legitReq = out.actual_request_legit_origin as any;
  const untrustedReq = out.actual_request_untrusted_origin as any;
  const noOriginReq = out.actual_request_no_origin as any;

  out.pass = Boolean(
    (out.source_check as any).app_ts_uses_corsOptions &&
      (out.source_check as any).no_hardcoded_wildcard_or_reflect_true_in_corsOptions &&
      (out.source_check as any).corsOptions_sets_credentials_true &&
      // legit origin preflight: allowed, exact origin echoed, credentials permitted
      legitPre.allowOrigin === LEGIT_ORIGIN &&
      legitPre.allowCredentials === "true" &&
      // untrusted origin preflight: NOTHING permissive leaks — no ACAO, no ACAC
      untrustedPre.allowOrigin === null &&
      untrustedPre.allowCredentials === null &&
      // same pattern on the actual (non-preflight-visible-to-us) response headers
      legitReq.allowOrigin === LEGIT_ORIGIN &&
      legitReq.allowCredentials === "true" &&
      untrustedReq.allowOrigin === null &&
      untrustedReq.allowCredentials === null &&
      // no-Origin (non-browser) callers are simply not CORS-gated (401 from
      // requireAuth for the fake token, not a CORS-layer rejection)
      noOriginReq.status === 401
  );

  fs.writeFileSync(path.join(__dirname, "cors_node_retest_evidence.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(out.pass ? "PASS" : "FAIL");
  process.exit(out.pass ? 0 : 1);
}

main().catch((err) => {
  console.error("CORS retest failed:", err);
  process.exit(1);
});
