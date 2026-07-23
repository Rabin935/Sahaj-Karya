# HTTP Request Smuggling — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Nginx ↔ Express request framing — Content-Length / Transfer-Encoding consistency, HTTP/1.1 keep-alive, ambiguous header rejection

---

## 1. Executive summary

Sahaj-Karya’s reverse-proxy config previously focused on Host allow-listing and WebSocket upgrade, but did **not** explicitly reject ambiguous body-framing headers. Classic **CL.TE** request smuggling exploits a front proxy that frames by `Content-Length` while a backend frames by `Transfer-Encoding: chunked`, desynchronizing a keep-alive connection so a smuggled request (e.g. `GET /admin/secret`) is processed as a second request.

| Control | Before | After |
|---|---|---|
| CL + TE together | Not rejected in app Nginx snippet | Nginx `400` via `sahaj_reject_cl_te` |
| Obfuscated TE | Not checked | Nginx `400` unless TE is exactly `chunked` |
| HTTP/1.0 | Accepted | `505` (framing / keep-alive quirks) |
| Upstream framing | `proxy_http_version 1.1` only | + `proxy_request_buffering on`, API `Connection ""`, separate `/socket.io/` |
| Express defense-in-depth | None | `rejectAmbiguousBodyHeaders` on rawHeaders |

Isolated CL.TE lab: **desync succeeded before rules**, **blocked after**. Node middleware retest: **PASS**.

---

## 2. Audit findings

### 2.1 Prior Nginx (`deploy/nginx/sahajkarya.conf`)

- Host catch-all → 444; trusted `X-Forwarded-*` overwrite — good for Host attacks.
- `proxy_http_version 1.1` and WebSocket `Upgrade` / `Connection` — present.
- **Missing:** maps/`if` to reject CL+TE; obfuscated TE checks; HTTP/1.0 rejection; explicit `proxy_request_buffering on`; split API vs Socket.IO Connection handling; upstream keepalive pool.

### 2.2 Express

- `express.json` parses bodies after Node’s HTTP parser; no app-level check for duplicate/conflicting `Content-Length` / `Transfer-Encoding` on `rawHeaders`.
- Direct access to `:4000` (bypassing Nginx) had no framing ambiguity guard.

### 2.3 Risk demonstrated (Phase A)

Vulnerable dual-parser keep-alive lab (Burp HTTP Request Smuggler–style **CL.TE**):

1. Client sends both `Content-Length` and `Transfer-Encoding: chunked`, body = `0\r\n\r\n` + `GET /admin/secret …`.
2. TE-aware backend ends the first request at the `0` chunk.
3. Leftover bytes become a **second** request: `GET /admin/secret`.
4. Evidence: `backend_request_count: 2`, `desync_achieved: true`.

---

## 3. Implementation

### 3.1 Hardened Nginx (`deploy/nginx/sahajkarya.conf`)

- Maps: `$sahaj_reject_cl_te`, `$sahaj_te_obfuscated`.
- Reject HTTP/1.0 with `505`.
- `upstream sahaj_backend` with `keepalive`; API location uses `Connection ""`; `/socket.io/` keeps Upgrade.
- `proxy_request_buffering on` / `proxy_buffering on` so upstream receives a normalized, Nginx-framed body.

Vulnerable contrast snippet (demo only): `deploy/nginx/sahajkarya.vulnerable-demo.conf`.

### 3.2 Express middleware

`backend/src/middleware/rejectAmbiguousBodyHeaders.ts` — registered in `app.ts` **before** body parsers:

- Duplicate `Content-Length` / `Transfer-Encoding` → 400  
- Both CL and TE → 400 (`CL_TE_CONFLICT`)  
- TE not exactly `chunked` → 400  
- Non-decimal CL → 400  

---

## 4. Attack demonstration

### Phase A — Vulnerable

| Check | Result |
|---|---|
| CL.TE payload | Desync **achieved** |
| Smuggled request | `GET /admin/secret HTTP/1.1` |
| Backend request count | 2 |

### Phase B — Hardened

| Check | Result |
|---|---|
| Same CL.TE at front door | **400** `CL_TE_CONFLICT` |
| `Transfer-Encoding: chunked, identity` | **Rejected** |
| HTTP/1.0 | **505** |
| Clean `Content-Length` POST | **Allowed** |
| Desync after reject | **False** |

Evidence: `backend/scripts/http_smuggling_demo_evidence.json` — **PASS**.  
Express retest: `backend/scripts/http_smuggling_node_retest_evidence.json` — **PASS**.

Reproduce:

```bash
python backend/scripts/http_smuggling_demo.py
cd backend && node scripts/http_smuggling_node_retest.js
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Nginx normalizes / rejects ambiguous CL+TE | ✅ |
| HTTP/1.1 + consistent keep-alive / hop-by-hop handling | ✅ |
| Backend rejects duplicate/conflicting length headers | ✅ |
| Isolated smuggling demo shows gap then fix | ✅ |
| Retest confirms smuggling no longer succeeds | ✅ |

---

## 6. Files touched

| Path | Change |
|---|---|
| `deploy/nginx/sahajkarya.conf` | CL/TE maps, HTTP/1.0 reject, buffering, upstream, split locations |
| `deploy/nginx/sahajkarya.vulnerable-demo.conf` | Demo-only vulnerable contrast |
| `backend/src/middleware/rejectAmbiguousBodyHeaders.ts` | New |
| `backend/src/app.ts` | Mount middleware early |
| `backend/scripts/http_smuggling_demo.py` | CL.TE lab + config audit |
| `backend/scripts/http_smuggling_node_retest.js` | Express framing retest |
| `HTTP_Request_Smuggling_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Prefer terminating TLS at Nginx and never exposing Express `:4000` publicly.
- Modern Nginx/Node already reject many malformed frames; these controls are **defense in depth** and document intent for auditors.
- HTTP/2 frontends change the smuggling surface (H2.CL / H2.TE); when enabling `http2`, keep the same CL/TE rejection maps on the HTTP/1.1 upstream hop.
