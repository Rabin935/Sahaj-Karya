# Sahaj-Karya

**Sahaj-Karya** ("easy work" in Nepali) is a role-based HR platform — attendance, leave, tasks, performance reviews, disciplinary records, documents, and payroll (with a simulated eSewa disbursement flow) — built for a multi-sector organization with four distinct user roles.

It doubles as a **security engineering case study**: every module is built with a specific threat model in mind (IDOR, CSRF, XSS, SSRF, credential stuffing, session fixation, privilege escalation, NoSQL/SQL injection, insecure file upload, header smuggling), and the codebase's audit trail (commit history + inline `AUDIT` comments) documents the vulnerability, the fix, and *why* the fix works.

> Built as a 6th-semester security project. Not production-hardened for real payroll/PII — treat secrets, sandbox credentials, and demo accounts accordingly.

---

## Table of contents

- [Tech stack](#tech-stack)
- [System architecture](#system-architecture)
- [Roles & modules](#roles--modules)
- [Folder structure](#folder-structure)
- [Security implementation](#security-implementation)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Demo accounts](#demo-accounts)

---

## Tech stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui · TanStack Query · Recharts · next-themes |
| **Backend** | Node.js · Express 5 · TypeScript · Zod (schema validation) |
| **Database** | PostgreSQL 16 via Prisma ORM |
| **Cache / sessions** | Redis (ioredis) — rate-limit counters, refresh-token family store; falls back to in-memory in dev if unreachable |
| **Auth** | JWT (access + refresh, rotation + reuse detection) · argon2id password hashing · TOTP MFA (`otplib` + QR) · Cloudflare Turnstile · custom icon-based human-check |
| **File / media** | Multer + magic-byte validation (`file-type`) · Cloudinary (avatars) · local disk + signed URLs (documents/payslips) |
| **Payroll** | PDFKit (payslip PDFs) · simulated eSewa gateway (deterministic sandbox, no live network calls) |
| **Realtime** | Socket.IO (origin-checked handshake) |
| **Security middleware** | Helmet · isomorphic-DOMPurify · custom CSRF (Origin/Referer), CORS allow-list, Host allow-list, ambiguous-header rejection |
| **Infra / deploy** | Docker Compose (Postgres + Redis) · Nginx (reverse proxy, header hardening) |
| **Logging** | Winston (structured logs) + append-only DB audit log |

---

## System architecture

```mermaid
flowchart TB
    Browser["Browser"]

    subgraph Edge["Nginx (deploy/nginx)"]
        NG["Reverse proxy · header hardening<br/>Content-Length/Transfer-Encoding conflict rejection"]
    end

    subgraph FE["Frontend — Next.js (frontend/)"]
        Proxy["src/proxy.ts<br/>per-request CSP nonce, security headers"]
        Pages["App Router pages<br/>(dashboard)/* per-role views"]
    end

    subgraph BE["Backend API — Express (backend/)"]
        MW["Middleware chain<br/>CORS · CSRF · Host allow-list · rate limit · requireAuth · RBAC · requireStepUp"]
        Modules["Modules<br/>auth · employees · attendance · leave · tasks<br/>reviews · disciplinary · documents · payroll · sectors · admin"]
    end

    PG[("PostgreSQL<br/>via Prisma")]
    Redis[("Redis<br/>rate limits · refresh sessions")]
    Cloudinary["Cloudinary<br/>(avatars)"]
    eSewa["eSewa gateway<br/>(simulated sandbox)"]

    Browser -->|HTTPS| NG --> Proxy --> Pages
    Pages -->|fetch, same-hostname resolved| MW
    MW --> Modules
    Modules --> PG
    Modules --> Redis
    Modules --> Cloudinary
    Modules -.simulated.-> eSewa
```

**Request flow:** every API request passes through CORS/CSRF/Host checks → auth (JWT access token) → RBAC role gate → (for sensitive payroll/role actions) a short-lived step-up token → the module's Zod-validated controller. Sensitive fields (national ID, bank account, salary, MFA secret) are AES-256-GCM-encrypted at the Prisma layer, never in plaintext at rest.

---

## Roles & modules

| Role | Can do |
|---|---|
| **employee** | View own profile/attendance/payroll/leave/tasks, check in/out, apply for leave, submit tasks, upload documents, enroll MFA |
| **manager** | Everything an employee can, plus: view team attendance, approve/reject team leave, assign & review sector tasks, create performance reviews |
| **hr_staff** | Everything a manager can, plus: create/update employee records, verify documents, file disciplinary cases, run payroll (create/approve/disburse batches, single-employee "Pay"/"Pay All", step-up required) |
| **admin** | Everything hr_staff can, plus: deactivate employees, manage sectors, system admin panel |

---

## Folder structure

```
Sahaj-Karya/
├── docker-compose.yml        # Postgres + Redis for local dev
├── deploy/
│   └── nginx/                # reverse-proxy configs (incl. a deliberately
│                              # vulnerable-demo variant for the CORS/header audit)
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma     # full data model
│   │   ├── migrations/
│   │   └── seed.ts           # demo accounts across every role/sector
│   └── src/
│       ├── config/env.ts     # typed, validated env loader
│       ├── lib/               # crypto, jwt, prisma client, redis/kv store,
│       │                      # audit log, storage, sanitize, humanCheck,
│       │                      # turnstile, cloudinary, safeOutboundFetch (SSRF guard)
│       ├── middleware/        # requireAuth, rbac, requireStepUp, rateLimit,
│       │                      # csrf, allowedHost, sanitizeInput,
│       │                      # rejectAmbiguousBodyHeaders, validate, upload
│       ├── modules/<name>/    # one folder per resource:
│       │                      # <name>.schemas.ts (Zod) + .service.ts + .controller.ts + .routes.ts
│       ├── realtime/          # Socket.IO setup (origin-checked)
│       └── types/             # Express Request augmentation (req.user)
└── frontend/
    └── src/
        ├── app/
        │   ├── login/
        │   └── (dashboard)/   # attendance, payroll, employees, leave, tasks,
        │                      # reviews, disciplinary, documents, sectors, admin, profile
        ├── components/
        │   ├── layout/        # sidebar, topbar
        │   ├── providers/     # auth-provider, query-provider, theme
        │   ├── payroll/, employees/, shared/, ui/
        ├── lib/
        │   ├── api/            # typed fetch clients per module + shared client.ts
        │   └── hooks/          # TanStack Query hooks per module
        └── proxy.ts            # per-request CSP nonce + security headers
```

---

## Security implementation

Grouped by concern — each item is a live, working control in this codebase, not just a comment:

**Authentication & session**
- Password hashing with **argon2id**; password history (last 5) + 90-day expiry reject reuse (`auth.service.ts`)
- **JWT access + refresh** tokens; refresh tokens rotate on every use, and reuse of an already-rotated token revokes the entire session family
- **MFA** — self-service TOTP enrollment (QR + live-OTP confirmation before activation, so `mfaEnabled` can never be set without a proven working secret)
- **Step-up auth** — a short-lived token required for sensitive actions (payroll batch approve/disburse, salary edits, role changes), obtained via password/OTP re-verification, and for the payroll "Pay" flow, an additional human-check phase
- **Login hardening** — per-IP and per-account rate limits, account lockout after repeated failures, Cloudflare Turnstile CAPTCHA after repeated failures, and a custom visible icon-selection human-check as a second factor before token issuance
- Refresh cookie: `httpOnly`, `Secure` in production, `SameSite=Lax` (tuned for legitimate cross-port/LAN dev while still blocking cross-site CSRF)

**Access control**
- Centralized **RBAC** middleware (`requireRole`) plus per-resource **ownership checks** (`requireOwnershipOrRole`) — prevents both privilege escalation and IDOR
- Sector-scoped queries for managers (can only see their own sector's team)
- HR **peer-isolation** — one HR staff account cannot view another's sensitive/disciplinary records

**Data protection**
- **AES-256-GCM field-level encryption** for national ID, bank account number, salary figures, and MFA secrets
- Payment webhook secret and gateway credentials are read server-side only, never returned in any API response, and required (no insecure fallback) in production
- Idempotency keys on payroll disbursement to prevent double-payment on retry

**Input / output hardening**
- Zod schema validation (`strictObject` — rejects unknown keys) on every endpoint
- **DOMPurify** sanitization on free-text fields to prevent stored XSS
- Uploaded files validated by **magic bytes** (not client-supplied MIME/extension), stored under UUID keys outside any statically-served path, served only via short-lived signed URLs
- **SSRF allow-list** (`safeOutboundFetch.ts`) validates any outbound gateway URL against a fixed host allow-list — never trusts a URL from request input

**Network / transport**
- Custom **CORS allow-list** (no `Origin` reflection, no wildcard-with-credentials)
- Custom **CSRF** defense — Origin/Referer check on state-changing requests
- **Host header allow-list** at the app layer (defense-in-depth behind Nginx)
- Rejects ambiguous `Content-Length`/`Transfer-Encoding` combinations (HTTP request-smuggling defense), verified against both Nginx and Node's own parser
- Per-request **CSP with a nonce** (script/style), `frame-ancestors 'none'`, strict `connect-src`
- Socket.IO handshake origin-checked (CSWSH defense)

**Observability**
- Append-only **audit log** covering every sensitive action (login failures, MFA/step-up events, payroll runs, role/salary changes, avatar/document updates) with actor, resource, and IP
- Structured logging via Winston

---

## Getting started

```bash
# 1. Start Postgres + Redis
docker compose up -d

# 2. Backend
cd backend
npm install
cp .env.example .env        # edit secrets — see below
npm run prisma:migrate
npm run seed                 # demo accounts across every role/sector
npm run dev                  # http://localhost:4000

# 3. Frontend (separate terminal)
cd frontend
npm install
# create .env.local — see below
npm run dev                  # http://localhost:3000
```

---

## Environment variables

### `backend/.env` (copy from `backend/.env.example`)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `PORT`, `NODE_ENV` | Server port / environment |
| `CLIENT_ORIGIN`, `APP_URL` | Canonical trusted origins (never derived from the `Host` header) |
| `CORS_ALLOWED_ORIGINS`, `SOCKET_ALLOWED_ORIGINS`, `CSRF_ALLOWED_ORIGINS`, `ALLOWED_HOSTS` | Optional extra allow-listed origins/hosts (comma-separated) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | HS256 secrets, ≥32 bytes high-entropy — generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL_DAYS` | Token lifetimes (access must be ≤15m) |
| `FIELD_ENCRYPTION_KEY` | AES-256-GCM key, 32 bytes base64 — generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `REDIS_URL` | Optional in dev (in-memory fallback if unreachable) |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `SIGNED_URL_TTL_MIN` | Local file storage config |
| `PAYMENT_GATEWAY`, `PAYMENT_GATEWAY_BASE_URL`, `PAYMENT_GATEWAY_ALLOWED_HOSTS` | Simulated eSewa gateway + SSRF allow-list |
| `PAYMENT_WEBHOOK_SECRET` | Required in production — no hard-coded fallback |
| `ESEWA_MERCHANT_CODE`, `ESEWA_SECRET_KEY` | eSewa sandbox merchant credentials (unused while the gateway call is simulated) |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret (required in production; dev defaults to Cloudflare's always-pass test secret) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` | Avatar upload storage (optional — only enforced when an upload is attempted) |

> **Never commit a real `.env`.** Rotate any secret that ever touches source control.

### `frontend/.env.local`

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_PORT` | Backend port (default `4000`) — the client resolves the API origin from the browser's own hostname + this port, so the same build works on `localhost` or a LAN/VM IP |
| `NEXT_PUBLIC_API_URL` | Optional override with a fixed API origin (e.g. a real production domain) — takes precedence over the hostname-resolution above |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key (public, pairs with the backend's `TURNSTILE_SECRET_KEY`) |

> Anything without `NEXT_PUBLIC_` stays server-side only. Never prefix a secret (e.g. a Cloudinary API secret) with `NEXT_PUBLIC_` — that inlines it into the browser bundle.

---

## Demo accounts

Seeded via `npm run seed` (backend). All accounts use password **`Password123!`**.

| Email | Role | Notes |
|---|---|---|
| `admin@sahaj.test` | admin | Full system access |
| `hr@sahaj.test` | hr_staff | Development sector |
| `hr2@sahaj.test` | hr_staff | Peer-isolation demo — cannot view `hr@`'s sensitive/disciplinary records |
| `manager.dev@sahaj.test` | manager | Development sector |
| `manager.design@sahaj.test` | manager | Design sector |
| `employee@sahaj.test` | employee | Development sector |
| `employee2@sahaj.test` | employee | Development sector |
| `employee3@sahaj.test` | employee | Design sector — cross-sector isolation demo |

Run `npm run seed` (extra `seed-data.ts`) for a larger bulk dataset (`qa.*`, `social.*` accounts) if you need more volume for UI/pagination testing.
