# HTTP Host Header Attack — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Password-reset / invite link generation, email templates, redirect URL building, Nginx Host allow-listing

---

## 1. Executive summary

Sahaj-Karya previously had **no password-reset or invite email flow** and **did not build absolute URLs from `Host` / `X-Forwarded-Host`**. That meant there was no live Host-header sink yet — but also no safe pattern for when reset emails were added.

This pass:

1. Introduced a **password-reset API** and email templates that build links **only from `APP_URL`** (environment-configured canonical domain).
2. Added optional **`ALLOWED_HOSTS`** app middleware and a production **Nginx** config that accepts only the expected `server_name` and drops other Hosts (`return 444`).
3. Demonstrated the classic vulnerability with a Host-trusting builder (forged Host → attacker domain in the reset link), then confirmed the fixed builder **always** emits `APP_URL` regardless of forged Host / `X-Forwarded-Host`.

| Control | Before | After |
|---|---|---|
| Password-reset emails | Not implemented | Implemented; links from `APP_URL` only |
| Invite link helper | N/A | `buildInviteLink()` from `APP_URL` |
| Trust request Host for URLs | N/A (no sink) | Explicitly forbidden in production builders |
| Nginx Host allow-list | Missing | `deploy/nginx/sahajkarya.conf` |
| App Host allow-list | Missing | `ALLOWED_HOSTS` + `enforceAllowedHost` |

---

## 2. Audit findings

### 2.1 Prior state

| Check | Result |
|---|---|
| `req.get('host')` / `req.headers.host` used to build URLs | **Not found** |
| `X-Forwarded-Host` used for links | **Not found** |
| Password reset / forgot-password | **Not implemented** |
| Invitation / magic-link emails | **Not implemented** |
| Redirects from Host/Referer/Origin | **Not found** (hardcoded `/dashboard`) |
| `CLIENT_ORIGIN` for CORS | Present (env allow-list — good) |
| Nginx / reverse-proxy Host hardening | **Missing** |
| `trust proxy = 1` | Present — affects `req.ip` only, not link generation |

### 2.2 Risk if implemented incorrectly

The standard Host-header attack against password reset:

1. Attacker sends `POST /forgot-password` with `Host: evil-attacker.example` (or `X-Forwarded-Host`).
2. App builds `https://evil-attacker.example/reset-password?token=...` and emails it.
3. Victim clicks; attacker captures the token and resets the account.

Mitigation: **never** take the link origin from the request; use a hardcoded env domain; reject unexpected Hosts at the reverse proxy.

---

## 3. Implementation

### 3.1 Canonical application URL — `APP_URL`

`backend/src/config/env.ts`:

- `appUrl` from `APP_URL` (fallback `CLIENT_ORIGIN` / `http://localhost:3000`)
- Optional `allowedHosts` from `ALLOWED_HOSTS`

`.env.example` documents both.

### 3.2 Safe URL builders — `backend/src/lib/appUrl.ts`

```ts
buildAppUrl(pathname, query?)          // uses env.appUrl only
buildPasswordResetLink(token)
buildInviteLink(token)
```

A deliberately vulnerable helper `buildPasswordResetLinkFromHostHeader()` is retained **only** for lab comparison / demos — production reset code never calls it.

### 3.3 Password reset flow

| Piece | Role |
|---|---|
| `POST /api/auth/forgot-password` | Rate-limited; issues opaque token in KV; emails link |
| `POST /api/auth/reset-password` | Validates token; argon2id new password |
| `passwordReset.service.ts` | Token hashed (SHA-256) in Redis/KV; 15-minute TTL |
| `mailer.ts` | HTML/text templates; lab outbox under `backend/var/outbox/` |

Reset link construction:

```ts
const resetLink = buildPasswordResetLink(token); // APP_URL + /reset-password?token=...
```

Audit metadata records `requestHost` / `requestForwardedHost` **alongside** `appUrlUsed` to prove the forged Host was ignored.

### 3.4 Host allow-list middleware

`middleware/allowedHost.ts` — when `ALLOWED_HOSTS` is set, rejects unexpected `Host` / `X-Forwarded-Host` with `400 Invalid Host header`. Wired early in `app.ts`.

### 3.5 Nginx — `deploy/nginx/sahajkarya.conf`

- `default_server` with `server_name _; return 444;` — drops unknown Hosts  
- Named `server_name sahajkarya.example.com ...` only  
- Overwrites `X-Forwarded-Host` with `$host` so clients cannot inject it  

---

## 4. Attack demonstration

**Harnesses:** `backend/scripts/host_header_demo.py`, `backend/scripts/host_header_node_retest.js`  
**Also verified:** `tsx` import of production `appUrl.ts` helpers.

### Phase A — Vulnerable (trust Host)

```
Request Host: evil-attacker.example
X-Forwarded-Host: evil-attacker.example
Generated reset link: https://evil-attacker.example/reset-password?token=lab-reset-token-demo-only
Points to attacker domain: True
```

### Phase B — Hardened (`APP_URL`)

```
APP_URL: http://localhost:3000
Generated reset link: http://localhost:3000/reset-password?token=lab-reset-token-demo-only
Ignores forged Host / uses APP_URL: True
```

Production helper retest (`buildPasswordResetLink` vs Host-based helper): **PASS**.

Reproduce:

```bash
set APP_URL=http://localhost:3000
python backend/scripts/host_header_demo.py
cd backend && node scripts/host_header_node_retest.js
```

Optional live probe (API running):

```bash
set SAHAJ_API_BASE=http://localhost:4000
set SAHAJ_RESET_EMAIL=employee@sahaj.test
python backend/scripts/host_header_demo.py
```

Expected: `devResetLink` host is `localhost` (from `APP_URL`), not `evil-attacker.example`.

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Find Host / X-Forwarded-Host URL sinks | ✅ Audited (none pre-existing; safe builders added) |
| Hardcoded / env-configured application domain | ✅ `APP_URL` |
| Password-reset links ignore request Host | ✅ `buildPasswordResetLink` |
| Invite links ignore request Host | ✅ `buildInviteLink` |
| Nginx only accepts expected Host | ✅ `deploy/nginx/sahajkarya.conf` |
| Demo forged Host → attacker link | ✅ Phase A evidence |
| Retest → always `APP_URL` | ✅ Phase B + Node + tsx PASS |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/config/env.ts` | `appUrl`, `allowedHosts` |
| `backend/src/lib/appUrl.ts` | Safe (+ demo-vulnerable) URL builders |
| `backend/src/lib/mailer.ts` | Reset/invite templates + outbox |
| `backend/src/modules/auth/passwordReset.service.ts` | Reset/invite token flow |
| `backend/src/modules/auth/auth.controller.ts` | forgot/reset handlers |
| `backend/src/modules/auth/auth.routes.ts` | Routes + rate limits |
| `backend/src/modules/auth/auth.schemas.ts` | Zod schemas |
| `backend/src/middleware/allowedHost.ts` | Host allow-list |
| `backend/src/middleware/rateLimit.ts` | Forgot/reset limiters |
| `backend/src/app.ts` | Wire `enforceAllowedHost` |
| `backend/src/lib/audit.ts` | Reset audit actions |
| `backend/.env.example` | `APP_URL` / `ALLOWED_HOSTS` |
| `deploy/nginx/sahajkarya.conf` | Proxy Host hardening |
| `backend/scripts/host_header_*.py/js` | Demo + evidence |
| `Host_Header_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Set production `APP_URL=https://sahajkarya.example.com` (no trailing slash) and matching Nginx `server_name`.  
- Enable `ALLOWED_HOSTS=sahajkarya.example.com` behind the proxy for defense in depth.  
- Swap the file outbox mailer for real SMTP/SES in production; keep using `buildAppUrl()`.  
- Frontend `/reset-password` page can consume the token query param and call `POST /api/auth/reset-password` (API is ready).

**No commit was created. No new git/GitHub branch was created.**
