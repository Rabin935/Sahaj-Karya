/**
 * CORS misconfiguration live demo — real backend code, real Chromium via
 * Playwright. Answers the question a CORS audit is actually about: can an
 * untrusted origin's own JavaScript read an authenticated response?
 *
 * That specifically requires a real browser — a plain Node `fetch()` has no
 * concept of the Same-Origin Policy at all and would "succeed" regardless of
 * what CORS headers the server sends, which would make for a meaningless
 * demo. Playwright gives real SOP/CORS enforcement.
 *
 * Phase real_app_baseline: this repo's actual, currently-shipped
 * `backend/src/app.ts` (`cors({ origin: env.clientOrigin, credentials: true })`
 * — a static single trusted origin, not a reflection of the caller's Origin).
 * Confirms the untrusted origin cannot read the response while the
 * legitimate frontend origin can.
 *
 * Phase regression_lab (A_vulnerable / B_hardened): reproduces the exact
 * misconfiguration named in the audit brief — `origin: true` (reflect any
 * Origin) combined with `credentials: true` — as an isolated lab, because
 * the shipped app does not have this bug live. This is not a hypothetical:
 * the identical `{ origin: true, credentials: true }` pattern already exists
 * elsewhere in this codebase, in Socket.IO's explicitly-gated
 * `SOCKET_INSECURE_DEMO` mode (see WebSocket_Security_Report.md) — so it is
 * a realistic mistake for this app, just not one made on the REST API.
 * A_vulnerable shows the untrusted origin successfully reading "sensitive"
 * data. B_hardened swaps in the new allow-list `corsOptions` and shows the
 * same untrusted origin is rejected, while a legitimate-origin request in
 * the same lab still succeeds.
 *
 * Run: npx tsx scripts/cors_demo.ts
 */
import fs from "fs";
import path from "path";
import http from "http";
import type { Server } from "http";
import express, { type Express } from "express";
import cors from "cors";
import { chromium, type Browser } from "playwright";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/db";

const HARDENED_PORT = 4000;
const LAB_PORT = 4403;
const LEGIT_HOST = "localhost";
const LEGIT_PORT = 3000;
const UNTRUSTED_HOST = "127.0.0.1";
const UNTRUSTED_PORT = 6062;

const POC_HTML = fs.readFileSync(path.join(__dirname, "cors_poc_untrusted.html"), "utf8");

const SENSITIVE_PAYLOAD = {
  message: "SENSITIVE: employee bank details, salaries, national IDs would live here",
  employeeCount: 42,
  demoMarker: "cors-poc-sensitive-data",
};

function startPlainHttpServer(host: string, port: number, body: () => string): Promise<Server> {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(body());
    });
    server.listen(port, host, () => resolve(server));
  });
}

function closeServer(server: Server | undefined): Promise<void> {
  return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
}

/** Reads what the PAGE ITSELF (running on the given origin) was able to observe — the actual question a CORS audit asks. */
async function readPocResult(browser: Browser, pocUrl: string): Promise<{ status: string; httpStatus?: number; body?: string; error?: string }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (process.env.CORS_DEBUG) {
    page.on("console", (msg) => console.error("DEBUG console:", msg.type(), msg.text()));
    page.on("requestfailed", (req) => console.error("DEBUG requestfailed:", req.method(), req.url(), req.failure()?.errorText));
    page.on("response", (res) => console.error("DEBUG response:", res.status(), res.url(), JSON.stringify(res.headers())));
  }
  await page.goto(pocUrl);
  await page.waitForFunction(() => (window as any).__corsPocResult?.status !== "pending", { timeout: 10_000 }).catch(() => {});
  const result = await page.evaluate(() => (window as any).__corsPocResult);
  await context.close();
  return result;
}

async function main() {
  const evidence: Record<string, unknown> = { generated_at: new Date().toISOString() };
  const servers: Server[] = [];
  const browser = await chromium.launch();

  try {
    // -----------------------------------------------------------------
    // PHASE real_app_baseline — this repo's actual, currently-shipped app
    // -----------------------------------------------------------------
    const { app: realApp } = await import("../src/app");
    const { signAccessToken } = await import("../src/lib/jwt");
    const { requireAuth } = await import("../src/middleware/auth");

    const demoToken = signAccessToken({ sub: "demo-user-id", role: "hr_staff", employeeId: null, sectorId: null });

    // realApp already ends its middleware stack with notFoundHandler/
    // errorHandler (registered at import time), so a route appended directly
    // onto it would never be reached. Mount a test-only route on an outer
    // harness in front instead (same trick as the CSRF demo), applying the
    // exact same `corsOptions` the real app's own cors() middleware uses —
    // this exercises the real, shipped CORS policy, not a re-implementation
    // of it.
    // NB: cors() must be mounted with app.use (matches every HTTP method),
    // not as route-specific middleware on app.get() — Express only invokes
    // .get() handlers for GET requests, so a cross-origin preflight OPTIONS
    // would never reach a route-scoped cors() at all and would 404 instead
    // of getting a proper (allowed or denied) CORS response.
    const { corsOptions } = await import("../src/lib/corsOptions");
    const realHarness = express();
    realHarness.use("/__test/sensitive", cors(corsOptions));
    realHarness.get("/__test/sensitive", requireAuth, (_req, res) => {
      res.json(SENSITIVE_PAYLOAD);
    });
    realHarness.use(realApp);

    const realServer = realHarness.listen(HARDENED_PORT);
    servers.push(realServer);
    const legitServer = await startPlainHttpServer(LEGIT_HOST, LEGIT_PORT, () => POC_HTML);
    servers.push(legitServer);
    const untrustedServer = await startPlainHttpServer(UNTRUSTED_HOST, UNTRUSTED_PORT, () => POC_HTML);
    servers.push(untrustedServer);

    const legitResult0 = await readPocResult(
      browser,
      `http://${LEGIT_HOST}:${LEGIT_PORT}/?api=http://localhost:${HARDENED_PORT}&token=${demoToken}`
    );
    const untrustedResult0 = await readPocResult(
      browser,
      `http://${UNTRUSTED_HOST}:${UNTRUSTED_PORT}/?api=http://localhost:${HARDENED_PORT}&token=${demoToken}`
    );

    evidence.real_app_baseline = {
      legit_origin_result: legitResult0,
      legit_origin_can_read_data: legitResult0.status === "read",
      untrusted_origin_result: untrustedResult0,
      untrusted_origin_can_read_data: untrustedResult0.status === "read",
    };

    await closeServer(realServer);
    await closeServer(legitServer);
    await closeServer(untrustedServer);
    servers.length = 0;

    // -----------------------------------------------------------------
    // PHASE regression_lab — A_vulnerable (origin:true) / B_hardened (allow-list)
    // -----------------------------------------------------------------
    function buildLabApp(useAllowList: boolean): Express {
      const app = express();
      const labCors = useAllowList
        ? cors(corsOptions)
        : // The exact misconfiguration named in the audit brief: reflect any
          // requesting Origin, combined with credentials:true. Isolated to
          // this lab app only — never the real one.
          cors({ origin: true, credentials: true });
      app.use("/__test/sensitive", labCors); // app.use, not .get — must also handle the OPTIONS preflight
      app.get("/__test/sensitive", requireAuth, (_req, res) => {
        res.json(SENSITIVE_PAYLOAD);
      });
      return app;
    }

    async function runLabPhase(useAllowList: boolean) {
      const labApp = buildLabApp(useAllowList);
      const labServer: Server = await new Promise((resolve) => {
        const s = labApp.listen(LAB_PORT, () => resolve(s));
      });
      const legitServerLab = await startPlainHttpServer(LEGIT_HOST, LEGIT_PORT, () => POC_HTML);
      const untrustedServerLab = await startPlainHttpServer(UNTRUSTED_HOST, UNTRUSTED_PORT, () => POC_HTML);

      const legitResult = await readPocResult(browser, `http://${LEGIT_HOST}:${LEGIT_PORT}/?api=http://localhost:${LAB_PORT}&token=${demoToken}`);
      const untrustedResult = await readPocResult(
        browser,
        `http://${UNTRUSTED_HOST}:${UNTRUSTED_PORT}/?api=http://localhost:${LAB_PORT}&token=${demoToken}`
      );

      await closeServer(labServer);
      await closeServer(legitServerLab);
      await closeServer(untrustedServerLab);

      return {
        used_allow_list: useAllowList,
        legit_origin_result: legitResult,
        legit_origin_can_read_data: legitResult.status === "read",
        untrusted_origin_result: untrustedResult,
        untrusted_origin_can_read_data: untrustedResult.status === "read",
      };
    }

    const A_vulnerable = await runLabPhase(false);
    const B_hardened = await runLabPhase(true);

    evidence.regression_lab = { A_vulnerable, B_hardened };

    const baseline = evidence.real_app_baseline as any;
    evidence.pass = Boolean(
      baseline.legit_origin_can_read_data &&
        !baseline.untrusted_origin_can_read_data &&
        A_vulnerable.untrusted_origin_can_read_data && // the reproduced vulnerability
        A_vulnerable.legit_origin_can_read_data &&
        !B_hardened.untrusted_origin_can_read_data && // the fix
        B_hardened.legit_origin_can_read_data // legit traffic still works
    );
  } finally {
    await browser.close();
    for (const s of servers) await closeServer(s);
  }

  fs.writeFileSync(path.join(__dirname, "cors_demo_evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  console.log((evidence as any).pass ? "PASS" : "FAIL");
  process.exit((evidence as any).pass ? 0 : 1);
}

main().catch((err) => {
  console.error("CORS demo failed:", err);
  process.exit(1);
});
