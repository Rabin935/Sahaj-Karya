# JWT Security Implementation Report — Sahaj-Karya

**Branch:** `jwt-security-hardening` (isolated; changes not committed per request)  
**Date:** 23 July 2026  
**Scope:** Access/refresh JWT signing & verification, secret strength, claims, token lifecycle, cookie flags, attack demo + retest

---

## 1. Executive summary

Sahaj-Karya’s JWT stack was reviewed and hardened. The signing algorithm is now **explicitly pinned to HS256** on every `sign` and `verify` path (access, refresh, step-up, file download). Secrets must be **≥32 bytes**, non-dictionary, and loaded only from environment variables (`.env` is gitignored). Access tokens remain **≤15 minutes**. Refresh tokens continue to use **httpOnly + SameSite=strict** cookies (Secure in production) with **rotation and reuse detection**. Payloads contain only identity/RBAC claims — **no salary or national ID**.

On this branch a deliberately weakened verifier was exploited via weak-secret dictionary crack and `alg:none` forgery; after applying the allow-list and strong secret, the same forged tokens were **rejected**.

| Control | Before | After |
|---|---|---|
| Algorithm on verify | Implicit (library default) | `algorithms: ["HS256"]` allow-list |
| Algorithm on sign | Implicit HS256 | Explicit `algorithm: "HS256"` |
| Secret strength | Required but unvalidated | Min 32 bytes + blocklist + unique-char floor |
| Access TTL | Default 15m (overridable to any value) | Enforced ≤15 minutes in `env.ts` |
| Refresh cookie | httpOnly / SameSite=strict / Secure@prod | Unchanged (confirmed) |
| Rotation / reuse | Redis family + jti | Unchanged (confirmed) |
| Sensitive claims | Not present | Explicit reject-list on verify |

---

## 2. Review findings (pre-hardening)

### 2.1 Signing algorithm

Library: `jsonwebtoken` ^9.0.3. Without `algorithms` on `verify`, the server did not explicitly reject unexpected `alg` header values. That is the classic setup for **`alg: none`** and **algorithm-confusion** classes of attack when verification trusts the token header.

**Files (before):** `backend/src/lib/jwt.ts`, `stepUp.ts`, `storage.ts` — `jwt.verify(token, secret)` with no allow-list.

### 2.2 Secret strength & storage

- Secrets loaded via `required("JWT_ACCESS_SECRET")` / `JWT_REFRESH_SECRET` from `.env`.
- `.env` listed in `backend/.gitignore` — not in source control.
- No minimum length / entropy check at boot (weak values like `secret` would have been accepted).

### 2.3 Token lifecycle

| Token | TTL | Storage |
|---|---|---|
| Access | `JWT_ACCESS_TTL` default **15m** | JSON body → in-memory frontend store → `Authorization: Bearer` |
| Refresh | `JWT_REFRESH_TTL_DAYS` default **7d** | Cookie `refresh_token` |
| Step-up | 5m | `X-Step-Up-Token` header |
| Download | `SIGNED_URL_TTL_MIN` (default 10m) | Path token |

Refresh cookie options (`auth.service.ts`):

- `httpOnly: true`
- `secure: env.isProduction`
- `sameSite: "strict"`
- `path: "/api/auth"`

Rotation: each refresh issues a new `jti`, overwrites Redis `refresh:family:{familyId}`. Reuse of an old refresh token deletes the family and forces re-login (`TOKEN_REUSE_DETECTED`).

### 2.4 Payload contents

Access claims: `sub`, `role`, `employeeId`, `sectorId`.  
Refresh claims: `sub`, `familyId`, `jti`.  

**No** salary, national ID, SSN, bank account, or password material. JWTs are signed but only Base64url-encoded — sensitive fields must stay out of the payload.

---

## 3. Implementation (fixes applied)

### 3.1 Strict algorithm allow-list — `backend/src/lib/jwt.ts`

```ts
export const JWT_ALGORITHMS = ["HS256"] as const;
const SIGN_OPTIONS = { algorithm: JWT_ALGORITHMS[0] };
const VERIFY_OPTIONS = { algorithms: [...JWT_ALGORITHMS] };
```

Applied to access/refresh sign+verify, and mirrored in `middleware/stepUp.ts` and `lib/storage.ts`.

Also added claim guards that reject tokens containing `salary`, `nationalId`, `ssn`, `bankAccount`, `password`, or `passwordHash`.

### 3.2 High-entropy secrets — `backend/src/config/env.ts`

- Minimum **32 bytes** UTF-8 length.
- Blocklist of dictionary secrets (`secret`, `password`, …).
- Minimum unique-character floor.
- Escape hatch `JWT_ALLOW_WEAK_SECRETS=1` **only** for isolated demos (never production).
- `JWT_ACCESS_TTL` parsed and capped at **≤ 15 minutes**.

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### 3.3 Cookie / lifecycle (confirmed, minor comment hardening)

`refreshCookieOptions()` documents httpOnly / Secure / SameSite=strict and points to rotation + reuse detection in `rotateTokenPair()`.

### 3.4 `.env.example`

Updated placeholders and generation instructions so real secrets are never suggested as committed defaults.

---

## 4. Attack demonstration (isolated branch)

**Tooling:** PyJWT + a jwt_tool-style dictionary crack / forge harness  
(`backend/scripts/jwt_security_demo.py`), plus Node retest with `jsonwebtoken` (`backend/scripts/jwt_node_retest.js`).

### Phase A — Deliberately weakened config (exploit)

1. Issued an HS256 access token with weak secret `secret`.
2. Dictionary-cracked the signature (jwt_tool `-C` equivalent) → recovered `secret`.
3. Forged a new token with `role: "admin"` (privilege escalation).
4. Crafted an `alg: "none"` unsigned admin token.
5. Vulnerable verifier **accepted both**, treating the attacker as `admin`.

Evidence excerpt (`jwt_demo_evidence.json`):

| Step | Result |
|---|---|
| Cracked secret | `secret` |
| Forged admin HS256 | Accepted by vulnerable verifier |
| `alg:none` admin | Accepted by vulnerable verifier |

### Phase B — Hardened config (retest)

Allow-list `algorithms: ["HS256"]` + strong secret (≥48 chars high entropy):

| Attack | Result |
|---|---|
| Forged token signed with weak secret | **REJECTED** — InvalidSignatureError / invalid signature |
| `alg:none` | **REJECTED** — InvalidAlgorithmError / signature required |
| `alg: RS256` confusion header | **REJECTED** — algorithm not allowed |
| Dictionary crack vs strong secret | **Failed** (`null`) |
| Legitimate HS256 token | **Accepted** |

Node `jsonwebtoken` retest: **PASS** (legit OK; forged + none rejected; signed header `alg=HS256`).

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Signing algorithm explicitly enforced server-side | ✅ `HS256` allow-list on all verify paths |
| Reject `alg: none` | ✅ Demonstrated rejected post-fix |
| Reject HS256/RS256 confusion | ✅ RS256 header rejected by allow-list |
| High-entropy secret outside source control | ✅ Env-only; strength validated; `.env` gitignored |
| Access token expiry ≤ 15 minutes | ✅ Default + hard cap in `env.ts` |
| Refresh: httpOnly / Secure / SameSite cookies | ✅ httpOnly + SameSite=strict; Secure in production |
| Refresh rotation + reuse detection | ✅ Redis family/jti (pre-existing, confirmed) |
| No sensitive PII/salary in JWT payload | ✅ Lean claims + forbidden-claim guard |

---

## 6. Files changed

| Path | Change |
|---|---|
| `backend/src/lib/jwt.ts` | Algorithm pin, claim validation |
| `backend/src/config/env.ts` | Secret strength + TTL cap |
| `backend/src/middleware/stepUp.ts` | Algorithm pin |
| `backend/src/lib/storage.ts` | Algorithm pin |
| `backend/src/modules/auth/auth.service.ts` | Cookie option documentation |
| `backend/.env.example` | Strong-secret guidance |
| `backend/scripts/jwt_security_demo.py` | Attack / retest harness |
| `backend/scripts/jwt_node_retest.js` | jsonwebtoken retest |
| `backend/scripts/jwt_demo_evidence.json` | Captured exploit evidence |
| `JWT_Security_Report.md` / `.pdf` | This report |

---

## 7. How to reproduce the demo

```bash
# From repo root, on branch jwt-security-hardening
pip install PyJWT
python backend/scripts/jwt_security_demo.py
cd backend && node scripts/jwt_node_retest.js
```

Expected: Phase A shows successful forge under weak config; Phase B prints `PASS` with all attacks rejected.

---

## 8. Residual notes

- `Secure` on the refresh cookie is enabled when `NODE_ENV=production` (local HTTP cannot set Secure cookies). Deploy behind HTTPS.
- Refresh-family store falls back to in-memory KV if Redis is unreachable — fine for single-node dev; use Redis in production for multi-instance reuse detection.
- Access tokens remain XSS-reachable while in the page’s memory (Bearer design); keep the CSP/XSS posture strong and the 15m TTL short.

**Changes on this branch were intentionally left uncommitted.**
