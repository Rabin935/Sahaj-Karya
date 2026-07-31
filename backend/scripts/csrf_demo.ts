/**
 * CSRF live demo — real backend code, real Chromium via Playwright.
 *
 * Ground truth about "did the server receive/authenticate/process this
 * request" is captured with a request logger mounted as the very first
 * middleware server-side (before cors/auth/routes) and read back over plain
 * HTTP after each phase — NOT by reading the browser's `fetch()` responses.
 * A CORS-rejected "simple" cross-site request still reaches the server (that
 * is the whole CSRF threat model — the browser attaches ambient credentials
 * and fires the request regardless of what the *page* will be allowed to
 * read back), but Chromium does not expose that response to Playwright's
 * `page.on('response')` listener once its own CORS check fails — confirmed
 * empirically while building this harness (net::ERR_FAILED, no 'response'
 * event, even though the server genuinely answered with a real status). The
 * server-side log sidesteps that entirely and is authoritative.
 *
 * Phase real_app_baseline: forges cross-site requests against THIS repo's
 * actual, currently-shipped code (backend/src/app.ts as-is: refresh cookie
 * SameSite=Strict, every business route behind requireAuth's Authorization-
 * header check, plus the new enforceCsrfOrigin middleware) — proves the
 * named endpoints (leave decision, payroll disbursement, admin role change)
 * and the one cookie-authenticated endpoint (/api/auth/refresh) are not
 * exploitable via classic CSRF today.
 *
 * Phase regression_lab (A_vulnerable / B_hardened): the real app doesn't
 * have a live gap, so — mirroring this repo's existing convention for
 * "insecure lab mode" demos (see backend/scripts/websocket_security_demo.ts)
 * — this phase reproduces the ONE realistic regression that would reopen a
 * CSRF hole here: the refresh cookie issued with SameSite=None (e.g. a proxy
 * stripping the attribute, or a future change loosening it), no
 * enforceCsrfOrigin middleware. A_vulnerable shows the forged cross-site
 * request succeeds (the ambient cookie is honored and the request reaches
 * real business logic — it only fails afterwards, at the DB layer, because
 * no local Postgres is available in this environment). B_hardened re-runs
 * the identical scenario with enforceCsrfOrigin mounted and shows it is
 * rejected before the cookie is ever consulted — proof the new middleware is
 * an independent second line of defense, not merely redundant with
 * SameSite.
 *
 * Run: npx tsx scripts/csrf_demo.ts
 */
import fs from "fs";
import path from "path";
import http from "http";
import type { Server } from "http";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { chromium, type BrowserContext } from "playwright";
import { v4 as uuidv4 } from "uuid";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/db";

const HARDENED_PORT = 4000;
const LAB_PORT = 4402;
const VICTIM_HOST = "localhost";
const VICTIM_PORT = 3000;
const EVIL_HOST = "127.0.0.1";
const EVIL_PORT = 6061;
const DEMO_USER_ID = "demo-user-id";

const EVIL_HTML = fs.readFileSync(path.join(__dirname, "csrf_poc_evil.html"), "utf8");

interface LoggedRequest {
  method: string;
  path: string;
  hasAuthHeader: boolean;
  hasCookieHeader: boolean;
  origin: string | null;
  status: number | null;
}

/** Mounted first, before every other middleware — sees every request that hits the process, regardless of what later middleware/CORS does with it. */
function requestLogger(log: LoggedRequest[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const entry: LoggedRequest = {
      method: req.method,
      path: req.path,
      hasAuthHeader: Boolean(req.headers.authorization),
      hasCookieHeader: Boolean(req.headers.cookie),
      origin: req.headers.origin ?? null,
      status: null,
    };
    log.push(entry);
    res.on("finish", () => {
      entry.status = res.statusCode;
    });
    next();
  };
}

function findLogged(log: LoggedRequest[], pathSubstring: string, method: string): LoggedRequest | undefined {
  return log.find((r) => r.path.includes(pathSubstring) && r.method === method);
}

function victimHtml(seedUrl: string) {
  return `<!doctype html><html><body><div id="status">pending</div>
<script>
  fetch(${JSON.stringify(seedUrl)}, { method: "POST", credentials: "include" })
    .then((r) => r.json())
    .then(() => { document.getElementById("status").textContent = "done"; })
    .catch((e) => { document.getElementById("status").textContent = "error:" + e; });
</script></body></html>`;
}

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

/**
 * Drives the evil page as a new tab IN THE VICTIM'S OWN BROWSER CONTEXT —
 * same cookie jar as the "login" tab. That is the entire CSRF premise: one
 * victim, one browser, an already-active session, who then (unknowingly)
 * loads a second, attacker-controlled site in another tab.
 */
async function runEvilPage(victimContext: BrowserContext, url: string): Promise<void> {
  const page = await victimContext.newPage();
  await page.goto(url);
  // Generous window: a forged request that reaches real business logic can
  // take several seconds to fail out at the (unreachable, by design in this
  // environment) database layer — that slow path is itself part of the
  // evidence, so we wait it out rather than racing it.
  await page.waitForTimeout(8000).catch(() => {});
  await page.close().catch(() => {});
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
    const { REFRESH_COOKIE_NAME, refreshCookieOptions } = await import("../src/modules/auth/auth.service");
    const { signRefreshToken } = await import("../src/lib/jwt");
    const { kvStore } = await import("../src/lib/kvStore");

    const realLog: LoggedRequest[] = [];

    // realApp already ends its middleware stack with notFoundHandler/errorHandler
    // (registered at import time), so appending routes/middleware directly onto
    // it would never be reached. Mount it as a sub-app behind our own logger and
    // test-only route instead — Express tries the outer app's stack first.
    const realHarness = express();
    realHarness.use(requestLogger(realLog));
    realHarness.use(cors({ origin: `http://${VICTIM_HOST}:${VICTIM_PORT}`, credentials: true }));
    realHarness.post("/__test/seed-session", async (_req, res) => {
      const familyId = uuidv4();
      const jti = uuidv4();
      await kvStore.set(`refresh:family:${familyId}`, jti, 3600);
      const token = signRefreshToken({ sub: DEMO_USER_ID, familyId, jti });
      res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions());
      res.json({ ok: true });
    });
    realHarness.get("/__test/log", (_req, res) => res.json(realLog));
    realHarness.use(realApp);

    const realServer = realHarness.listen(HARDENED_PORT);
    servers.push(realServer);
    const victimServer = await startPlainHttpServer(VICTIM_HOST, VICTIM_PORT, () =>
      victimHtml(`http://localhost:${HARDENED_PORT}/__test/seed-session`)
    );
    servers.push(victimServer);
    const evilServer = await startPlainHttpServer(EVIL_HOST, EVIL_PORT, () => EVIL_HTML);
    servers.push(evilServer);

    // Victim "logs in" in one browser context (same-site fetch sets the real cookie)...
    const victimCtx = await browser.newContext();
    const victimPage = await victimCtx.newPage();
    await victimPage.goto(`http://${VICTIM_HOST}:${VICTIM_PORT}/`);
    await victimPage.waitForFunction(
      () => (document.getElementById("status")?.textContent ?? "").length > 0 && document.getElementById("status")?.textContent !== "pending",
      { timeout: 10_000 }
    );
    const cookiesAfterLogin = await victimCtx.cookies();
    const refreshCookie = cookiesAfterLogin.find((c) => c.name === REFRESH_COOKIE_NAME);

    // ...then, still in that SAME browser context (same cookie jar — this is
    // what makes it CSRF: one victim, one browser, one active session, two
    // tabs/sites), the attacker's page forges requests to a different site.
    await runEvilPage(victimCtx, `http://${EVIL_HOST}:${EVIL_PORT}/?api=http://localhost:${HARDENED_PORT}`);
    await victimCtx.close();

    const realLogResp = await fetch(`http://localhost:${HARDENED_PORT}/__test/log`).then((r) => r.json() as Promise<LoggedRequest[]>);

    const payrollLogged = findLogged(realLogResp, "/api/payroll/batches/", "POST");
    const leaveLogged = findLogged(realLogResp, "/api/leave/", "PATCH");
    const adminLogged = findLogged(realLogResp, "/api/admin/users/", "PATCH");
    const refreshLogged = findLogged(realLogResp, "/api/auth/refresh", "POST");

    evidence.real_app_baseline = {
      refresh_cookie_attributes_issued: refreshCookie
        ? { sameSite: refreshCookie.sameSite, httpOnly: refreshCookie.httpOnly, secure: refreshCookie.secure, path: refreshCookie.path }
        : null,
      payroll_disburse: payrollLogged,
      payroll_disburse_reached_server_but_blocked: payrollLogged?.status === 401 || payrollLogged?.status === 403,
      leave_decision: leaveLogged,
      leave_decision_never_reached_server: leaveLogged === undefined,
      admin_role_change: adminLogged,
      admin_role_change_never_reached_server: adminLogged === undefined,
      refresh_attempt: refreshLogged,
      refresh_cookie_was_attached_to_forged_request: refreshLogged?.hasCookieHeader ?? false,
      refresh_blocked: refreshLogged?.status === 401 || refreshLogged?.status === 403,
    };

    await closeServer(realServer);
    await closeServer(victimServer);
    await closeServer(evilServer);
    servers.length = 0;

    // -----------------------------------------------------------------
    // PHASE regression_lab — A_vulnerable / B_hardened
    // -----------------------------------------------------------------
    async function buildLabApp(withCsrfMiddleware: boolean): Promise<{ app: Express; log: LoggedRequest[] }> {
      const authRoutesModule = await import("../src/modules/auth/auth.routes");
      const { errorHandler, notFoundHandler } = await import("../src/middleware/errorHandler");
      const { enforceCsrfOrigin } = await import("../src/middleware/csrf");
      const { REFRESH_COOKIE_NAME: cookieName } = await import("../src/modules/auth/auth.service");
      const { signRefreshToken: signRT } = await import("../src/lib/jwt");
      const { kvStore: kv } = await import("../src/lib/kvStore");

      const log: LoggedRequest[] = [];
      const app = express();
      app.use(requestLogger(log));
      app.use(cors({ origin: `http://${VICTIM_HOST}:${VICTIM_PORT}`, credentials: true }));
      app.use(cookieParser());
      app.use(express.json());

      if (withCsrfMiddleware) {
        app.use(enforceCsrfOrigin);
      }

      // Deliberately weakened stand-in for /api/auth/login: same cookie name
      // and same refresh-token machinery as production, but SameSite=None —
      // an isolated reproduction of what a SameSite regression looks like.
      app.post("/__test/seed-session-insecure", async (_req, res) => {
        const familyId = uuidv4();
        const jti = uuidv4();
        await kv.set(`refresh:family:${familyId}`, jti, 3600);
        const token = signRT({ sub: DEMO_USER_ID, familyId, jti });
        res.cookie(cookieName, token, {
          httpOnly: true,
          secure: true, // required by browsers for SameSite=None to be honored at all
          sameSite: "none" as const,
          path: "/api/auth",
          maxAge: 3600_000,
        });
        res.json({ ok: true });
      });
      app.get("/__test/log", (_req, res) => res.json(log));

      app.use("/api/auth", authRoutesModule.default);
      app.use(notFoundHandler);
      app.use(errorHandler);
      return { app, log };
    }

    async function runLabPhase(withCsrfMiddleware: boolean) {
      const { app: labApp } = await buildLabApp(withCsrfMiddleware);
      const labServer: Server = await new Promise((resolve) => {
        const s = labApp.listen(LAB_PORT, () => resolve(s));
      });
      const victimServerLab = await startPlainHttpServer(VICTIM_HOST, VICTIM_PORT, () =>
        victimHtml(`http://localhost:${LAB_PORT}/__test/seed-session-insecure`)
      );
      const evilServerLab = await startPlainHttpServer(EVIL_HOST, EVIL_PORT, () => EVIL_HTML);

      const victimCtxLab = await browser.newContext();
      const victimPageLab = await victimCtxLab.newPage();
      await victimPageLab.goto(`http://${VICTIM_HOST}:${VICTIM_PORT}/`);
      await victimPageLab.waitForFunction(
        () => (document.getElementById("status")?.textContent ?? "").length > 0 && document.getElementById("status")?.textContent !== "pending",
        { timeout: 10_000 }
      );
      const cookiesLab = await victimCtxLab.cookies();
      const refreshCookieLab = cookiesLab.find((c) => c.name === "refresh_token");

      await runEvilPage(victimCtxLab, `http://${EVIL_HOST}:${EVIL_PORT}/?api=http://localhost:${LAB_PORT}`);
      await victimCtxLab.close();

      const labLogResp = await fetch(`http://localhost:${LAB_PORT}/__test/log`).then((r) => r.json() as Promise<LoggedRequest[]>);
      await closeServer(labServer);
      await closeServer(victimServerLab);
      await closeServer(evilServerLab);

      const refreshLoggedLab = findLogged(labLogResp, "/api/auth/refresh", "POST");

      return {
        csrf_middleware_active: withCsrfMiddleware,
        refresh_cookie_attributes_issued: refreshCookieLab
          ? { sameSite: refreshCookieLab.sameSite, httpOnly: refreshCookieLab.httpOnly, secure: refreshCookieLab.secure }
          : null,
        refresh_attempt: refreshLoggedLab,
        cookie_was_sent_cross_site: refreshLoggedLab?.hasCookieHeader ?? false,
        blocked_by_csrf_middleware: refreshLoggedLab?.status === 403,
        reached_business_logic_past_cookie_check:
          refreshLoggedLab !== undefined && refreshLoggedLab.hasCookieHeader && refreshLoggedLab.status !== 403,
      };
    }

    const A_vulnerable = await runLabPhase(false);
    const B_hardened = await runLabPhase(true);

    evidence.regression_lab = { A_vulnerable, B_hardened };

    const baseline = evidence.real_app_baseline as any;
    evidence.pass = Boolean(
      baseline.payroll_disburse_reached_server_but_blocked &&
        baseline.leave_decision_never_reached_server &&
        baseline.admin_role_change_never_reached_server &&
        !baseline.refresh_cookie_was_attached_to_forged_request &&
        baseline.refresh_blocked &&
        A_vulnerable.cookie_was_sent_cross_site &&
        A_vulnerable.reached_business_logic_past_cookie_check &&
        B_hardened.blocked_by_csrf_middleware &&
        !B_hardened.reached_business_logic_past_cookie_check
    );
  } finally {
    await browser.close();
    for (const s of servers) await closeServer(s);
  }

  fs.writeFileSync(path.join(__dirname, "csrf_demo_evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  console.log((evidence as any).pass ? "PASS" : "FAIL");
  process.exit((evidence as any).pass ? 0 : 1);
}

main().catch((err) => {
  console.error("CSRF demo failed:", err);
  process.exit(1);
});
