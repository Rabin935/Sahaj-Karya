# SSRF — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026
**Working branch:** `security` (no new git/GitHub branch created; changes left uncommitted)
**Scope:** Any server-side code that makes outbound HTTP requests based on user-supplied input — the eSewa/Khalti payroll disbursement integration, webhook callback URLs, and document/image fetch-by-URL features.

---

## 1. Executive summary

This audit's first finding is that **no server-side outbound-HTTP-request functionality exists anywhere in Sahaj-Karya today**, driven by user input or otherwise:

- The eSewa/Khalti payroll disbursement call (`backend/src/modules/payroll/gateway.service.ts`) is **fully simulated** — it performs no network I/O at all; it computes a deterministic reference ID and returns, by design, so the rest of the payroll workflow (idempotency, audit trail, payslip generation) can be exercised without a live sandbox account.
- The payroll webhook (`backend/src/modules/payroll/webhook.routes.ts`) is **inbound only** — the gateway calls this app; this app never calls out in response to a webhook payload.
- Document upload is a `multipart/form-data` file upload, not a "fetch this URL" feature — there is no import-by-URL anywhere in the API.
- No HTTP client capable of making outbound requests (`axios`, `node-fetch`, `got`, `undici`, `superagent`, etc.) is even an installed dependency, and no schema anywhere has a `.url()`, `webhookUrl`, `callbackUrl`, or `imageUrl` field.

So "supply a malicious URL to a URL-accepting field" has no live field to target today. Rather than stop there, this pass built the actual infrastructure the brief asks for — a strict allow-list, private-IP blocking, and DNS-rebinding-safe resolution — as the **mandatory path for any future outbound call**, wired it into the one place in the codebase explicitly documented as intending to make a real one (the gateway disbursement call), and proved with live network requests that:

1. An **unguarded** outbound request (what a naive "fetch this URL" implementation does by default) happily reaches an internal service and returns its data.
2. The new `safeFetch()` rejects a raw private IP, a hostname that **resolves** to a private IP even when that hostname is on the allow-list (the DNS-rebinding end-state), a real public domain that simply isn't allow-listed, and a disallowed protocol — while a legitimate allow-listed HTTPS host still completes successfully.

`ssrf_demo_evidence.json` → `pass: true`. `ssrf_node_retest_evidence.json` → `pass: true`.

---

## 2. Audit

```
grep -rn "fetch(|axios|http\.request|https\.request|got\(|node-fetch" backend/src
→ modules/payroll/gateway.service.ts   (crypto only — no network calls; see below)
→ modules/payroll/webhook.routes.ts    (inbound HMAC-verified callback — no outbound calls)

grep -iE '"(axios|node-fetch|got|request|undici|superagent)"' backend/package.json
→ no matches — no HTTP client dependency installed

grep -n "\.url\(\)|webhookUrl|callbackUrl|imageUrl|avatarUrl" backend/src (schemas + prisma schema)
→ no matches
```

`disburseViaGateway` (`gateway.service.ts`) is explicit about this in its own comment: *"In a real deployment this would hit the gateway's REST API with the merchant credentials; here it deterministically 'succeeds'…"* — confirming by design intent, not just by absence of code, that this is the one place a real outbound call is expected to eventually exist.

---

## 3. Live demonstration

Since there is no live URL-accepting field to attack directly, the demonstration instead proves what matters: what an unguarded outbound call does versus what the new guarded one does, using real network requests (not mocked), against a real local "internal service" and a real public HTTPS host.

### Phase A — unguarded fetch (the vulnerability pattern)

An internal-only HTTP server was started on `127.0.0.1` (not `0.0.0.0` — genuinely loopback-only, exactly the kind of internal admin/metadata service SSRF targets) returning a distinguishing secret marker. A plain, unguarded outbound call — the default behavior of Node's `fetch()`/`http` module, and what any "fetch this URL" feature would do if written without SSRF protection — was pointed at it:

| | |
|---|---|
| Target | `http://127.0.0.1:4501/secret` |
| Result | **HTTP 200**, full internal payload returned |
| Internal secret leaked | **true** |

### Phase B — `safeFetch()` (the fix)

| Vector | Result |
|---|---|
| Raw private IP (`https://127.0.0.1:.../secret`), not on the allow-list | **Rejected** — `Host "127.0.0.1" is not on the outbound allow-list` |
| Hostname that **resolves** to a private IP (`https://localhost/secret`), placed on the allow-list anyway | **Rejected** — `Host "localhost" resolves to a private/reserved address (::1) — refusing to connect`. This is the direct proxy for DNS rebinding: even when the allow-list layer says yes, the DNS-resolution + IP-validation layer independently says no. |
| Real public domain (`https://example.org/`), not on the allow-list | **Rejected** — `Host "example.org" is not on the outbound allow-list` |
| Disallowed protocol (`http://example.com/`) to an otherwise allow-listed host | **Rejected** — `Protocol "http:" is not allowed — only https: is permitted` |
| Legitimate allow-listed HTTPS host (`https://example.com/`) | **Succeeded** — HTTP 200, real response |

(`example.com` — IANA's dedicated example/test domain — stands in for a real gateway host here; no live eSewa/Khalti sandbox credentials are available in this environment, but the mechanism under test, an allow-listed publicly-resolvable HTTPS host completing successfully, is identical regardless of which specific domain is used.)

Evidence: `backend/scripts/ssrf_demo_evidence.json` → `pass: true`.

Reproduce:
```bash
cd backend
npx tsx scripts/ssrf_demo.ts
```

### Phase C — retest: exhaustive IP-range coverage + gateway wiring

`backend/scripts/ssrf_node_retest.ts` exercises `isPrivateOrReservedIp()` directly against every range named in the brief plus the rest of RFC 1918 / RFC 6890:

| Range | Blocked? |
|---|---|
| `10.x` (RFC1918) | ✅ |
| `172.16–31.x` (RFC1918) | ✅ |
| `192.168.x` (RFC1918) | ✅ |
| `127.x` (loopback) | ✅ |
| **`169.254.x.x`** (link-local — where cloud metadata services like `169.254.169.254` live) | ✅ |
| `0.x`, `100.64.x` (CGNAT), `192.0.2.x`/`198.18.x`/`198.51.100.x`/`203.0.113.x` (test/benchmark), `224.x` (multicast), `240.x` (reserved), `255.255.255.255` | ✅ (all) |
| `::1`, `::` (IPv6 loopback/unspecified) | ✅ |
| `fc00::/7` (IPv6 unique-local) | ✅ |
| `fe80::/10` (IPv6 link-local) | ✅ |
| `::ffff:127.0.0.1`, `::ffff:169.254.169.254` (IPv4-mapped IPv6 — a common filter-bypass trick) | ✅ |
| A real public IPv4 and a real public IPv6 address | correctly **not** blocked |

Plus:

| Check | Result |
|---|---|
| `gateway.service.ts` imports and calls `validateOutboundUrlShape` | ✅ |
| `gateway.service.ts` never reads a URL from call parameters (only from env config) | ✅ |
| The real configured `PAYMENT_GATEWAY_BASE_URL` (`https://rc-epay.esewa.com.np`) passes allow-list validation | ✅ |
| A simulated misconfiguration (`PAYMENT_GATEWAY_BASE_URL` pointed at the AWS/GCP metadata address `169.254.169.254`) is rejected | ✅ — fails closed |

Evidence: `backend/scripts/ssrf_node_retest_evidence.json` → `pass: true`.

Reproduce:
```bash
cd backend
npx tsx scripts/ssrf_node_retest.ts
```

---

## 4. Implementation

### 4.1 `backend/src/lib/safeOutboundFetch.ts` (new)

The one sanctioned way to make an outbound HTTP request whose destination is, even indirectly, influenced by anything outside this codebase. Layered defenses, applied in order:

1. **Protocol allow-list** — `https:` only; `http:`, `file:`, `gopher:`, etc. are all rejected.
2. **Hostname allow-list** — exact host or a subdomain of an explicitly allowed host; no wildcards.
3. **DNS resolution before connecting**, with every resolved address checked against the private/reserved ranges above, for both IPv4 and IPv6 (including IPv4-mapped IPv6).
4. **Connection pinning** — the request is made to the *specific address already validated in step 3*, via a custom `lookup` function on the request, never re-resolved at connect time. This is what defeats DNS rebinding: an attacker who controls DNS for their domain cannot return a public IP for the validation check and a private IP for the actual TCP connect, because there is no second DNS query — the socket connects to the address that was already checked.
5. **No automatic redirects** — built on Node's `https.request` rather than the global `fetch()` specifically because `fetch()` follows redirects by default; `https.request` does not, so a 3xx response from an allow-listed host pointing at a disallowed one is surfaced to the caller as a plain response rather than silently chased.

```ts
export async function safeFetch(rawUrl: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const url = validateOutboundUrlShape(rawUrl, options.allowList);   // protocol + host allow-list
  const pinnedAddress = await resolveAndValidate(url.hostname);       // DNS + private-IP check
  // ...https.request(..., { lookup: (_h, _o, cb) => cb(null, [{ address: pinnedAddress, family }]) })
}
```

### 4.2 `backend/src/modules/payroll/gateway.service.ts`

`disburseViaGateway` now validates `env.paymentGatewayBaseUrl` against `env.paymentGatewayAllowedHosts` on every call, via the no-network-I/O `validateOutboundUrlShape` — even though the simulated block below it still does no real network I/O. This is a cheap, always-on guardrail against a misconfigured base URL (env only — **never** taken from request input) and is exactly the check a real implementation must retain the moment the simulated block is replaced with a genuine `safeFetch()` call (the intended replacement is documented inline). The disbursement flow's actual success/failure logic is unchanged — verified directly (§3 sanity check, `disburseViaGateway` still returns `{success:true, gatewayRefId:...}` for valid input).

### 4.3 `backend/src/config/env.ts` / `.env.example`

Added `PAYMENT_GATEWAY_BASE_URL` (defaults to eSewa's UAT host, `rc-epay.esewa.com.np`) and `PAYMENT_GATEWAY_ALLOWED_HOSTS` (defaults to `rc-epay.esewa.com.np,epay.esewa.com.np,khalti.com,a.khalti.com` — eSewa's sandbox/production hosts and Khalti's API hosts), overridable via env for a real merchant deployment.

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Review for server-side outbound requests based on user input | ✅ — none exist; documented explicitly |
| Payroll gateway / webhook / document-fetch-by-URL reviewed | ✅ — gateway simulated (no network I/O), webhook is inbound-only, no fetch-by-URL feature exists |
| Restrict outbound calls to a strict allow-list of known gateway domains | ✅ — `safeOutboundFetch.ts`, wired into `gateway.service.ts` |
| Reject any user-supplied callback/fetch URL | ✅ — no such field exists; `gateway.service.ts` confirmed to never read a URL from call parameters |
| Block internal/private IP ranges (169.254.x.x, 10.x, 127.x, etc.) at the network layer | ✅ — exhaustive range table, all verified live |
| Validate/resolve DNS before connecting to prevent DNS rebinding | ✅ — resolve-then-pin architecture; demonstrated against a hostname resolving to a private IP even while allow-listed |
| Demonstrate the current gap with a malicious URL | ✅ — reproduced via an unguarded-fetch comparison (§3, Phase A), since no live field exists to inject into directly |
| Capture evidence | ✅ — `ssrf_demo_evidence.json`, `ssrf_node_retest_evidence.json` |
| Apply the fix and retest | ✅ — both `pass: true`; legitimate allow-listed host still works; no regression in the simulated disbursement flow |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/lib/safeOutboundFetch.ts` | New — allow-list + private-IP blocking + DNS-pinned outbound HTTP client |
| `backend/src/modules/payroll/gateway.service.ts` | Validate the configured gateway base URL against the allow-list on every disbursement call |
| `backend/src/config/env.ts` | Add `paymentGatewayBaseUrl`, `paymentGatewayAllowedHosts` |
| `backend/.env.example` | Document `PAYMENT_GATEWAY_BASE_URL`, `PAYMENT_GATEWAY_ALLOWED_HOSTS` |
| `backend/scripts/ssrf_demo.ts` | Live demo — unguarded fetch reaching an internal target vs. `safeFetch()` rejecting every tested vector |
| `backend/scripts/ssrf_demo_evidence.json` | Captured demo evidence |
| `backend/scripts/ssrf_node_retest.ts` | Exhaustive IP-range retest + gateway-wiring verification |
| `backend/scripts/ssrf_node_retest_evidence.json` | Captured retest evidence |
| `SSRF_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- If a genuine image/avatar or "import document from URL" feature is ever added, or the payroll gateway integration becomes real, it **must** go through `safeFetch()` — this is now the only sanctioned outbound-request path in the codebase, and `ssrf_node_retest.ts`'s static check (`gateway_service_never_accepts_url_from_params`) is a template for the same static check to add for any future feature.
- `safeFetch()` does not currently support gateway hosts that require IP-based load-balancer allow-listing on the merchant side (some payment gateways document specific server IPs to whitelist on their end) — if eSewa/Khalti requires that, the pinned outbound IP is deterministic per call and can be logged/surfaced for that purpose.
- Redirects are refused rather than followed. If a real gateway integration legitimately redirects (uncommon for a JSON API, more common for hosted checkout pages), the caller must re-validate and re-call `safeFetch()` for the redirect target explicitly — never add blind redirect-following to this utility.
- This report's demo relies on real internet access (`example.com`/`example.org`) to prove the allow-list's positive case with a genuine successful HTTPS request; if this environment ever loses outbound network access, that one assertion (not the private-IP-blocking logic, which is fully offline) would need a reachable stand-in host.
