/**
 * Plain-fetch retest against the real, hardened app (backend/src/app.ts as
 * shipped) — no browser needed here: this just confirms the new
 * enforceCsrfOrigin middleware itself behaves correctly for every named
 * state-changing endpoint, that legitimate same-origin traffic is
 * unaffected, that safe (GET) methods are never blocked, and that the
 * signature-authenticated payroll webhook is correctly exempted.
 * (backend/scripts/csrf_demo.ts is the companion real-browser demo that
 * proves the SameSite/cookie mechanics, which do require a real browser.)
 *
 * Run: npx tsx scripts/csrf_node_retest.ts
 */
import fs from "fs";
import path from "path";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/db";

const PORT = 4001;
const LEGIT_ORIGIN = "http://localhost:3000";
const EVIL_ORIGIN = "http://evil.example";

async function main() {
  const out: Record<string, unknown> = {};

  // ---- static source checks -------------------------------------------
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "src", "app.ts"), "utf8");
  const authServiceSrc = fs.readFileSync(path.join(__dirname, "..", "src", "modules", "auth", "auth.service.ts"), "utf8");
  out.source_check = {
    app_ts_mounts_enforceCsrfOrigin: /app\.use\(enforceCsrfOrigin\)/.test(appSrc),
    refresh_cookie_is_sameSite_strict: /sameSite:\s*"strict"/.test(authServiceSrc),
  };

  // ---- live checks against the real app ---------------------------------
  const { app } = await import("../src/app");
  const server = app.listen(PORT);

  async function req(method: string, urlPath: string, origin: string | null) {
    const headers: Record<string, string> = {};
    if (origin) headers.Origin = origin;
    const res = await fetch(`http://localhost:${PORT}${urlPath}`, { method, headers });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // no body / non-JSON
    }
    return { status: res.status, body };
  }

  try {
    const targets: { name: string; method: string; path: string }[] = [
      { name: "payroll_disburse", method: "POST", path: "/api/payroll/batches/demo/disburse" },
      { name: "leave_decision", method: "PATCH", path: "/api/leave/demo/decision" },
      { name: "admin_role_change", method: "PATCH", path: "/api/admin/users/demo/role" },
    ];

    out.legit_origin = {};
    out.no_origin = {};
    out.evil_origin = {};

    for (const t of targets) {
      (out.legit_origin as any)[t.name] = await req(t.method, t.path, LEGIT_ORIGIN);
      (out.no_origin as any)[t.name] = await req(t.method, t.path, null);
      (out.evil_origin as any)[t.name] = await req(t.method, t.path, EVIL_ORIGIN);
    }

    // Safe method (GET) must never be blocked by the CSRF gate, any Origin.
    out.get_with_evil_origin_not_blocked = (await req("GET", "/health", EVIL_ORIGIN)).status !== 403;

    // Signature-authenticated gateway webhook must be exempt from the Origin check
    // (server-to-server call, no browser, no Origin header — must not 403).
    const webhookResult = await req("POST", "/api/webhooks/esewa", null);
    out.webhook_not_blocked_by_csrf = webhookResult.status !== 403;
    out.webhook_result = webhookResult;
  } finally {
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  }

  const legit = out.legit_origin as Record<string, { status: number }>;
  const noOrigin = out.no_origin as Record<string, { status: number }>;
  const evil = out.evil_origin as Record<string, { status: number }>;

  out.pass = Boolean(
    (out.source_check as any).app_ts_mounts_enforceCsrfOrigin &&
      (out.source_check as any).refresh_cookie_is_sameSite_strict &&
      // legit same-origin traffic is never 403'd by the new middleware (still
      // 401, from requireAuth, since no token is attached in this retest)
      Object.values(legit).every((r) => r.status !== 403) &&
      // forged / originless / evil-origin requests are all rejected by it
      Object.values(noOrigin).every((r) => r.status === 403) &&
      Object.values(evil).every((r) => r.status === 403) &&
      out.get_with_evil_origin_not_blocked &&
      out.webhook_not_blocked_by_csrf
  );

  fs.writeFileSync(path.join(__dirname, "csrf_node_retest_evidence.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(out.pass ? "PASS" : "FAIL");
  process.exit(out.pass ? 0 : 1);
}

main().catch((err) => {
  console.error("CSRF retest failed:", err);
  process.exit(1);
});
