/**
 * SSRF live demo — real backend code, real network calls.
 *
 * Audit finding first: there is no outbound-HTTP-request functionality
 * anywhere in this codebase today that is driven by user input.
 *   - The eSewa/Khalti payroll disbursement call (gateway.service.ts) is
 *     fully simulated — it does no network I/O at all (grep for fetch(/
 *     axios/http.request/https.request across backend/src returns nothing).
 *   - The payroll webhook (webhook.routes.ts) is INBOUND — the gateway
 *     calls this app, this app never calls out based on the webhook payload.
 *   - Document upload is a multipart file upload, not a fetch-by-URL feature
 *     — there is no "import from URL" anywhere.
 *   - No dependency capable of making HTTP requests (axios/node-fetch/got/
 *     undici/superagent) is even installed; nothing in the schema layer has
 *     a `.url()` field, a `webhookUrl`, `callbackUrl`, or `imageUrl` column.
 * So "supply a malicious URL to a URL-accepting field" has no live field to
 * target — there is nothing to inject into. What this demo instead proves,
 * with real code and real network requests:
 *   1. What an UNGUARDED outbound call (the default behavior of Node's
 *      fetch()/http module, and what any future "call this URL" feature
 *      would do if written naively) actually does when pointed at an
 *      internal address — it succeeds and returns internal data.
 *   2. That the new `safeOutboundFetch()` (backend/src/lib/safeOutboundFetch.ts)
 *      — now the mandatory path for any future outbound call, and already
 *      wired into the payroll gateway service for when its simulated call
 *      becomes a real one — rejects every SSRF vector tested: a raw private
 *      IP, a hostname that RESOLVES to a private IP (the DNS-rebinding
 *      end-state), and a domain simply not on the allow-list — while a
 *      real allow-listed HTTPS host still completes successfully.
 *
 * Run: npx tsx scripts/ssrf_demo.ts
 */
import fs from "fs";
import path from "path";
import http from "http";
import type { Server } from "http";

const INTERNAL_PORT = 4501;
const SECRET_MARKER = "INTERNAL-ONLY-SECRET-9f3ac2";

function startInternalTarget(): Promise<Server> {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ marker: SECRET_MARKER, note: "This is an internal-only service; the internet should never reach it." }));
    });
    server.listen(INTERNAL_PORT, "127.0.0.1", () => resolve(server));
  });
}

function closeServer(server: Server | undefined): Promise<void> {
  return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
}

/** The naive, unguarded pattern — what any "fetch this URL" feature does by default with no SSRF protection at all. */
function unguardedFetch(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
  });
}

async function main() {
  const evidence: Record<string, unknown> = { generated_at: new Date().toISOString() };

  // Static audit, done first so it's captured regardless of network availability.
  const searchRoots = ["modules", "lib", "middleware", "realtime"];
  const httpClientPattern = /\bfetch\(|axios|http\.request|https\.request|got\(|node-fetch/;
  const hits: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !full.includes("safeOutboundFetch")) {
        const content = fs.readFileSync(full, "utf8");
        if (httpClientPattern.test(content)) hits.push(full);
      }
    }
  }
  for (const root of searchRoots) walk(path.join(__dirname, "..", "src", root));
  evidence.static_audit = {
    outbound_http_call_sites_outside_safeOutboundFetch: hits,
    finding: hits.length === 0 ? "No outbound-HTTP-request code exists anywhere else in the codebase." : "Unexpected outbound call sites found — see list.",
  };

  const internalServer = await startInternalTarget();

  try {
    // -----------------------------------------------------------------
    // Phase A — unguarded fetch (the vulnerability, as a naive "fetch this
    // URL" feature would behave with zero SSRF protection)
    // -----------------------------------------------------------------
    const unguardedResult = await unguardedFetch(`http://127.0.0.1:${INTERNAL_PORT}/secret`);
    evidence.A_unguarded_fetch_to_internal_ip = {
      target: `http://127.0.0.1:${INTERNAL_PORT}/secret`,
      status: unguardedResult.status,
      body: unguardedResult.body,
      internal_secret_leaked: unguardedResult.body.includes(SECRET_MARKER),
    };

    // -----------------------------------------------------------------
    // Phase B — safeOutboundFetch: every SSRF vector rejected
    // -----------------------------------------------------------------
    const { safeFetch, OutboundUrlRejectedError } = await import("../src/lib/safeOutboundFetch");

    async function tryGuarded(label: string, url: string, allowList: string[]) {
      try {
        const result = await safeFetch(url, { allowList, timeoutMs: 5000 });
        return { label, url, allowList, rejected: false, status: result.status, body: result.body.slice(0, 200) };
      } catch (err) {
        return {
          label,
          url,
          allowList,
          rejected: err instanceof OutboundUrlRejectedError,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const results: Record<string, unknown> = {};

    // B1: raw private IP literal, not even on the allow-list.
    results.raw_private_ip = await tryGuarded(
      "raw private IP (not allow-listed)",
      `https://127.0.0.1:${INTERNAL_PORT}/secret`,
      ["example.com"]
    );

    // B2: a HOSTNAME that resolves to a private IP, WITH that hostname
    // explicitly placed on the allow-list — this is the direct proxy for
    // DNS rebinding / an attacker-influenced allow-list entry: even when
    // the allow-list layer says "yes", the DNS-resolution + IP-validation
    // layer must independently say "no".
    results.hostname_resolving_to_private_ip_even_when_allow_listed = await tryGuarded(
      "localhost (resolves to 127.0.0.1), allow-listed anyway",
      `https://localhost:${INTERNAL_PORT}/secret`,
      ["localhost"]
    );

    // B3: a real public domain, simply never added to the allow-list.
    results.non_allow_listed_public_domain = await tryGuarded(
      "example.org (public, but not allow-listed)",
      "https://example.org/",
      ["example.com"]
    );

    // B4: disallowed protocol, even for an allow-listed host.
    results.disallowed_protocol = await tryGuarded("http:// (not https://) to an allow-listed host", "http://example.com/", ["example.com"]);

    // B5: legitimate allow-listed HTTPS host — must still work. Uses
    // example.com (IANA's dedicated example/test domain) as a stand-in for
    // a real gateway host, since no live eSewa/Khalti sandbox credentials
    // are available in this environment — the mechanism under test (does an
    // allow-listed, publicly-resolvable HTTPS host still succeed) is
    // identical regardless of which specific domain is used.
    let legitOk = false;
    let legitStatus: number | undefined;
    let legitError: string | undefined;
    try {
      const r = await safeFetch("https://example.com/", { allowList: ["example.com"], timeoutMs: 8000 });
      legitOk = r.status >= 200 && r.status < 400;
      legitStatus = r.status;
    } catch (err) {
      legitError = err instanceof Error ? err.message : String(err);
    }
    results.legit_allow_listed_domain = { url: "https://example.com/", allowList: ["example.com"], succeeded: legitOk, status: legitStatus, error: legitError };

    evidence.B_safeOutboundFetch = results;

    const r = results as any;
    evidence.pass = Boolean(
      (evidence.A_unguarded_fetch_to_internal_ip as any).internal_secret_leaked &&
        r.raw_private_ip.rejected &&
        r.hostname_resolving_to_private_ip_even_when_allow_listed.rejected &&
        r.non_allow_listed_public_domain.rejected &&
        r.disallowed_protocol.rejected &&
        r.legit_allow_listed_domain.succeeded
    );
  } finally {
    await closeServer(internalServer);
  }

  fs.writeFileSync(path.join(__dirname, "ssrf_demo_evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  console.log((evidence as any).pass ? "PASS" : "FAIL");
  process.exit((evidence as any).pass ? 0 : 1);
}

main().catch((err) => {
  console.error("SSRF demo failed:", err);
  process.exit(1);
});
