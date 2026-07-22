# S Backend

Express + TypeScript + Prisma/PostgreSQL implementation of the Sahaj=Karya architecture spec: RBAC-secured HR, payroll, task and leave management for a multi-sector company.

## Stack

Express 5 · TypeScript · Prisma/PostgreSQL · Redis (rate limiting, refresh-token store, falls back to in-memory in dev) · JWT (access + refresh) · argon2id · AES-256-GCM field encryption · Multer + magic-byte file validation.

## Setup

```bash
# 1. Start Postgres + Redis
docker compose up -d          # from the repo root, one level up

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env          # already done; edit secrets if needed

# 4. Run migrations
npm run prisma:migrate

# 5. Seed demo data (accounts across every role)
npm run seed

# 6. Start the dev server
npm run dev                   # http://localhost:4000
```

## Demo accounts

All seeded accounts use password `Password123!`.

| Email | Role | Sector |
|---|---|---|
| admin@sahaj.test | admin | Development |
| hr@sahaj.test | hr_staff | Development |
| hr2@sahaj.test | hr_staff | Development (peer-isolation demo — hr@ cannot view hr2@'s disciplinary/sensitive records) |
| manager.dev@sahaj.test | manager | Development |
| manager.design@sahaj.test | manager | Design |
| employee@sahaj.test | employee | Development |
| employee2@sahaj.test | employee | Development |
| employee3@sahaj.test | employee | Design (cross-sector isolation demo) |

## Notes on deliberate design choices

- **Access tokens** are returned in the login response body and sent as `Authorization: Bearer <token>` — the client is expected to hold them in memory (not localStorage) and refresh via the httpOnly refresh cookie.
- **Refresh tokens** rotate on every use; reuse of an already-rotated token revokes the whole session family (`src/modules/auth/auth.service.ts`).
- **Step-up auth**: `POST /api/auth/mfa/verify` accepts either `{ otp }` (if the account has TOTP MFA enrolled) or `{ password }` (re-authentication), and returns a 5-minute `stepUpToken`. Sensitive routes (payroll batch create/approve/disburse, role changes) require it via the `X-Step-Up-Token` header.
- **Redis is optional in dev** — `src/lib/kvStore.ts` transparently falls back to an in-memory store if `REDIS_URL` is unreachable, so `npm run dev` still works without Docker running. This fallback is single-instance only; production should always have Redis.
- **File storage** is local disk under `uploads/` (UUID-named, outside any statically-served path) to mirror "S3/Cloudinary in prod, local + Multer in dev" from the spec. Access is only through short-lived signed download tokens (`/api/files/:token`), never a direct path.
- **Payment gateway** (`src/modules/payroll/gateway.service.ts`) is a deterministic simulation of the eSewa/Khalti sandbox — it always succeeds unless the computed amount is zero or the employee has no bank account on file, so the idempotency/audit/payslip-generation pipeline can be exercised without live sandbox credentials.
- **Payslips** are generated as plain-text receipts (not real PDFs) to avoid pulling in a PDF-rendering dependency — swap `generatePayslip` in `payroll.service.ts` for a real renderer (e.g. `pdfkit`) if needed.

## Project layout

```
src/
  config/env.ts        # typed env loader
  lib/                 # crypto, jwt, prisma client, redis/kv store, audit log, storage, sanitize, logger
  middleware/           # requireAuth, requireRole, requireOwnershipOrRole, requireStepUp, rate limit, validate, upload, error handler
  modules/<name>/       # one folder per resource: schemas (zod) + service + controller + routes
  types/                # Express request augmentation (req.user), Request/Response aliases
prisma/
  schema.prisma         # full data model from the architecture doc
  seed.ts               # demo data across every role/sector
```

## Security controls implemented

See the architecture doc §7 for the full threat/control table. All of the following are live and smoke-tested in this codebase: server-side ownership/scope checks on every resource (IDOR/privilege-escalation prevention), sector-scoped manager queries, JWT rotation + reuse detection, magic-byte file validation with UUID storage keys and signed URLs, Prisma parameterized queries, DOMPurify sanitization on free-text fields, Redis-backed login rate limiting + account lockout, idempotency keys on payroll disbursement, AES-256-GCM field-level encryption on national ID/bank account/salary/MFA secret/disciplinary description, HR peer-isolation, and an append-only audit log covering every sensitive action.
