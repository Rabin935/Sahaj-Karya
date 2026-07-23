# CORS Misconfiguration — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026
**Working branch:** `security` (no new git/GitHub branch created; changes left uncommitted)
**Scope:** `Access-Control-Allow-Origin` / `Access-Control-Allow-Credentials` behavior across the REST API, preflight (OPTIONS) response headers, and a live cross-origin proof-of-concept against an authenticated endpoint.

---

## 1. Executive summary

The audit brief describes the classic CORS misconfiguration: `Access-Control-Allow-Origin` reflecting whatever `Origin` the caller sends, combined with `Access-Control-Allow-Credentials: true` — the combination that lets *any* site read authenticated responses from a victim's browser. Sahaj-Karya's REST API (`backend/src/app.ts`) was **not** configured this way — `cors({ origin: env.clientOrigin, credentials: true })` already used a single fixed origin string, not a reflection of the caller's `Origin` header. A live test against the running app (below) confirms an untrusted origin cannot read authenticated responses today.

That single fixed string, however, is not a real *allow-list* — it can only ever trust exactly one origin, with no clean way to add a second (a staging domain, an apex+`www` pair) without weakening it. And the exact vulnerable pattern named in the brief — `origin: true` combined with `credentials: true` — **already exists elsewhere in this codebase**: Socket.IO's explicitly-gated `SOCKET_INSECURE_DEMO` mode (`backend/src/realtime/socket.ts`), audited and locked out of production in `WebSocket_Security_Report.md`. So it is a realistic mistake for this app specifically, just one that was never made on the REST API.

This pass:

1. **Demonstrated live** (real Chromium via Playwright, this repo's actual running app) that an untrusted test origin cannot read an authenticated response today, while the legitimate frontend origin can.
2. **Reproduced the named misconfiguration** in an isolated lab (`origin: true` + `credentials: true`, identical to the existing Socket.IO demo-mode pattern) and confirmed it *does* let the untrusted origin read "sensitive" data.
3. **Replaced** the single-string CORS config with an explicit, multi-origin allow-list (`backend/src/lib/corsOptions.ts`), reused by the app's main `cors()` middleware.
4. **Retested**: the untrusted origin is rejected (no `Access-Control-Allow-Origin`, no `Access-Control-Allow-Credentials` on either the preflight or the actual response), the legitimate frontend origin continues to work exactly as before, and non-browser callers (curl, the payment gateway webhook) are unaffected since CORS response headers don't apply to them.

`cors_demo_evidence.json` → `pass: true`. `cors_node_retest_evidence.json` → `pass: true`.

---

## 2. Audit

### 2.1 REST API (`backend/src/app.ts`) — before this pass

```ts
app.use(
  cors({
    origin: env.clientOrigin,   // a single fixed string, e.g. "http://localhost:3000"
    credentials: true,
  })
);
```

The `cors` npm package treats a **string** `origin` as a literal value to compare against the request's `Origin` header — it does *not* reflect the caller's origin back. This is meaningfully different from `origin: true` (reflect any origin) or `origin: "*"` (wildcard, which browsers refuse to pair with credentials anyway). So `Access-Control-Allow-Origin` was already never set to anything but `env.clientOrigin` verbatim, for any caller. Confirmed live below.

Gaps in the *pre-existing* config, distinct from the brief's named vulnerability:
- Only one origin can ever be trusted — no supported way to add a second without editing code.
- No test coverage existed proving the preflight behavior for a *disallowed* origin was actually safe (it happened to be, by construction of the `cors` package, but nothing verified it).

### 2.2 Everywhere else CORS is configured

```
grep -rn "cors(|Access-Control-Allow|origin:\s*true|origin:\s*\"\*\"" backend/src
→ backend/src/app.ts:57            cors({ origin: env.clientOrigin, credentials: true })
→ backend/src/realtime/socket.ts:94   : { origin: true, credentials: true }   ← insecure DEMO mode only
```

The Socket.IO hit is `attachRealtime`'s `mode === "insecure"` branch, gated by `SOCKET_INSECURE_DEMO=1` and explicitly refused when `NODE_ENV=production` (`backend/src/realtime/socket.ts`, already covered by `WebSocket_Security_Report.md`). Not a live issue, but the reason this audit treats "what if `origin: true` + `credentials: true` were used" as a realistic scenario rather than a strawman — it is the literal pattern this codebase already had to explicitly guard against once.

---

## 3. Live demonstration

No local Postgres/Docker instance is available in this environment, so the demo drives **this repo's actual `backend/src/app.ts`** with real Chromium (Playwright). Reading whether an untrusted origin's own JavaScript can access a response specifically requires real Same-Origin-Policy enforcement — a plain Node `fetch()` has no concept of "cross-origin" at all and would report success regardless of what CORS headers the server sent, which would make for a meaningless test. The standard way to test a CORS policy is used here: a request that *does* carry valid credentials (an `Authorization: Bearer` token, minted directly for a test user — no login flow needed) run from a genuinely different site (`http://127.0.0.1:6062`, vs the app's `localhost`), checking whether *that page's own script* can read the response.

### Phase 1 — `real_app_baseline`: this repo's app, exactly as shipped

| Origin | Result |
|---|---|
| `http://localhost:3000` (legitimate frontend) | **Read successfully** — HTTP 200, full JSON body visible to the page's own `fetch()` |
| `http://127.0.0.1:6062` (untrusted test origin) | **Blocked** — `TypeError: Failed to fetch` (the browser refused to expose the response to page JS) |

### Phase 2 — `regression_lab`: the exact misconfiguration named in the brief

**A_vulnerable** — `cors({ origin: true, credentials: true })` (isolated lab, identical to the existing Socket.IO insecure-demo pattern):

| Origin | Result |
|---|---|
| `http://localhost:3000` | Read successfully |
| `http://127.0.0.1:6062` (untrusted) | **Read successfully — the vulnerability, reproduced.** The untrusted origin's own page received the full "sensitive" JSON payload. |

**B_hardened** — same lab, swapped to the new allow-list `corsOptions`:

| Origin | Result |
|---|---|
| `http://localhost:3000` | Read successfully — legitimate traffic unaffected |
| `http://127.0.0.1:6062` (untrusted) | **Blocked** — `TypeError: Failed to fetch` |

Evidence: `backend/scripts/cors_demo_evidence.json` → `pass: true`.

Reproduce:
```bash
cd backend
npx tsx scripts/cors_demo.ts
```

### Phase 3 — retest: raw preflight/response headers on the real, hardened app

`backend/scripts/cors_node_retest.ts` uses plain Node `fetch()` deliberately — since Node doesn't enforce CORS client-side, it returns the server's raw headers regardless of origin, which is the precise tool for verifying the server-side contract itself (as opposed to what a browser lets a page see).

| Check | Legit origin (`localhost:3000`) | Untrusted origin (`evil.example`) |
|---|---|---|
| Preflight `Access-Control-Allow-Origin` | `http://localhost:3000` | **absent** |
| Preflight `Access-Control-Allow-Credentials` | `true` | **absent** |
| Actual-request `Access-Control-Allow-Origin` | `http://localhost:3000` | **absent** |
| Actual-request `Access-Control-Allow-Credentials` | `true` | **absent** |

A request with no `Origin` header at all (curl, the payment-gateway webhook, a mobile client) is not CORS-gated — it received a plain `401` from `requireAuth` (an invalid test token), the same as any other unauthenticated call; `Access-Control-Allow-Origin` is correctly never set for it either (there's no origin to echo), confirming non-browser callers are unaffected by this change.

Evidence: `backend/scripts/cors_node_retest_evidence.json` → `pass: true`.

Reproduce:
```bash
cd backend
npx tsx scripts/cors_node_retest.ts
```

---

## 4. Implementation

### 4.1 `backend/src/lib/corsOptions.ts` (new)

```ts
function buildAllowList(): Set<string> {
  const list = [
    env.clientOrigin,
    env.appUrl,
    ...(process.env.CORS_ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  ].filter(Boolean).map((o) => o.replace(/\/$/, ""));
  return new Set(list);
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);           // non-browser callers — CORS headers are moot for them
    if (isAllowedCorsOrigin(origin)) return callback(null, true);
    return callback(new Error(`Origin "${origin}" is not on the CORS allow-list`));
  },
  credentials: true,
};
```

An explicit allow-list — `CLIENT_ORIGIN` and `APP_URL` are always trusted, and an optional comma-separated `CORS_ALLOWED_ORIGINS` env var can add more (a staging domain, for example) without touching code. `Access-Control-Allow-Origin` is only ever echoed back for an origin actually present in this set, and only that literal value — never combined with a wildcard, never a blanket reflection of whatever the caller sent. This mirrors the allow-list pattern already used for the CSRF Origin check (`middleware/csrf.ts`) and the Socket.IO handshake (`realtime/socket.ts`), kept as its own small module here rather than merged with either — CORS, CSRF, and the socket handshake are different trust boundaries that may legitimately need different origins in the future (e.g. a partner integration might need a CORS exception without needing Socket.IO access).

### 4.2 `backend/src/app.ts`

```ts
import { corsOptions } from "./lib/corsOptions";
...
app.use(cors(corsOptions));
```

Straight swap for the previous inline `{ origin: env.clientOrigin, credentials: true }`.

### 4.3 `backend/.env.example`

Documented the new optional `CORS_ALLOWED_ORIGINS`, matching the existing `SOCKET_ALLOWED_ORIGINS` / `CSRF_ALLOWED_ORIGINS` documentation style.

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Review CORS config for `Access-Control-Allow-Origin` reflecting any origin + `credentials: true` | ✅ — not present on the REST API; the identical pattern found gated behind an existing, already-audited demo flag on Socket.IO |
| Replace with an explicit allow-list of trusted frontend origins | ✅ — `backend/src/lib/corsOptions.ts`, supports multiple origins via `CORS_ALLOWED_ORIGINS` |
| Credentialed requests only permitted from allow-listed origins | ✅ — verified via raw header inspection (§3, Phase 3) |
| Preflight (OPTIONS) responses don't leak permissive headers to untrusted origins | ✅ — no `Access-Control-Allow-Origin` / `-Credentials` on preflight *or* actual response for a disallowed origin |
| Demonstrate the misconfiguration with an authenticated cross-origin request from an untrusted origin | ✅ — reproduced live in an isolated lab (§3, Phase 2, `A_vulnerable`) |
| Capture evidence of sensitive data being returned | ✅ — full JSON body shown readable by the untrusted origin's own script |
| Apply the allow-list fix | ✅ |
| Retest: untrusted origin rejected, legitimate frontend still works | ✅ — both `cors_demo_evidence.json` and `cors_node_retest_evidence.json` `pass: true` |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/lib/corsOptions.ts` | New — explicit multi-origin CORS allow-list, used by the app's `cors()` middleware |
| `backend/src/app.ts` | Swapped inline single-origin CORS config for `corsOptions` |
| `backend/.env.example` | Document optional `CORS_ALLOWED_ORIGINS` |
| `backend/scripts/cors_poc_untrusted.html` | The proof-of-concept untrusted-origin page (reads an authenticated endpoint, reports whether it could) |
| `backend/scripts/cors_demo.ts` | Real-browser (Playwright) before/after demo — baseline + isolated regression lab |
| `backend/scripts/cors_demo_evidence.json` | Captured demo evidence |
| `backend/scripts/cors_node_retest.ts` | Plain-fetch raw header retest against the live, hardened app |
| `backend/scripts/cors_node_retest_evidence.json` | Captured retest evidence |
| `CORS_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- A no-`Origin` request currently still gets `Access-Control-Allow-Credentials: true` in the response (though never `Access-Control-Allow-Origin`, since there's nothing to echo) — harmless, since a browser requires *both* headers together to permit a credentialed cross-origin read, and this is inherent, standard behavior of the `cors` package's static `credentials` option rather than a per-origin decision. Noted for completeness, not changed, since it does not by itself expose anything.
- Non-browser tooling (curl, Postman, CI smoke tests, the eSewa webhook) is unaffected — CORS is purely a browser enforcement mechanism, and this app was already careful to authenticate those callers by other means (Bearer token / HMAC signature), not by relying on CORS as an access-control layer.
- The regression-lab phase (`origin: true` + `credentials: true`) is an intentionally isolated reproduction — it exists to prove the fix's value against exactly the pattern named in the audit brief, not because the REST API was ever shipped that way. It is, however, the same pattern this codebase's Socket.IO layer once needed explicit hardening against, which is why it was treated as a realistic scenario worth guarding the REST API against too, rather than a hypothetical.
- If a future deploy needs a second trusted frontend origin (staging, a marketing subdomain, etc.), add it to `CORS_ALLOWED_ORIGINS` rather than widening the `origin` callback's matching logic.
