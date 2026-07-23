# Information Disclosure — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Error handling, role-shaped API responses, application log redaction

---

## 1. Executive summary

Sahaj-Karya’s unhandled 500 path already returned a generic `"Internal server error"` without a stack. Remaining disclosure risks were **verbose `HttpError` / Zod payloads**, **plaintext national IDs** in employee serializers, **document `storageKey` leakage**, **peer-HR salary reads**, and **logs/mailer with no redaction**.

This pass adds a **centralized error handler** that keeps full detail server-side (scrubbed) and returns minimal client messages, a **winston log scrubber** for passwords/tokens/salary/NID/etc., **masked national IDs**, stripped `storageKey`s, and peer-HR isolation on payroll salary endpoints.

| Control | Before | After |
|---|---|---|
| Unhandled 500 body | Generic (good) | Generic + scrubbed server log |
| `HttpError` to client | Full internal message (IDs/status) | `publicMessage` + UUID/path sanitize in prod |
| Zod 400 | Full `details` flatten | Production: `{ error: "Validation failed" }` only |
| Logs | No redaction | Scrub passwords, tokens, NID, salary, … |
| Employee `nationalId` | Full decrypt for self/HR | Masked (last 4) |
| Document list/verify | Included `storageKey` | Stripped |
| HR peer salary | Readable by other HR | `assertNotPeerHrRecord` |

---

## 2. Audit findings

### 2.1 Errors

- `errorHandler.ts` already mapped Prisma `P2025`/`P2002` and returned generic 500s **without** stack in the JSON body.
- Gaps: `HttpError.message` returned verbatim (could embed employee UUIDs / batch status); Zod `details` exposed field schemas in all environments.

### 2.2 API over-exposure

- `serializeEmployee` returned **full plaintext `nationalId`** (bank was already masked).
- `listDocuments` / `verifyDocument` returned internal **`storageKey`**.
- Payroll `GET/PATCH /:employeeId` lacked peer-HR isolation → one HR could view another HR’s decrypted salary.
- Employee profile endpoints never included salary (payroll is separate) — confirmed; salary stays on payroll routes only.

### 2.3 Logging

- Winston had **no redaction format**.
- Dev mailer logged recipient + outbox filesystem path for messages that contain reset tokens.

---

## 3. Implementation

### 3.1 Central error handler — `middleware/errorHandler.ts`

- `HttpError` gains optional `publicMessage` + `code` (internal `message` for logs).
- Production client bodies pass through `sanitizeClientErrorMessage` (strip UUIDs, Windows/POSIX paths, `file.ts:line`, stack frames).
- Unhandled errors: **always** `{ error: "Internal server error" }` to the client; full scrubbed detail to winston.
- Never attach `stack`, Prisma `meta`, or filesystem paths to the response.

### 3.2 Log scrubbing — `lib/logger.ts`

- `scrubForLog()` deep-redacts keys matching password, token, authorization, cookie, nationalId, bankAccount, baseSalary, salary, mfaSecret, otp, resetLink, etc.
- Also redacts `Bearer …` and JWT-shaped strings.
- Applied as a winston format before JSON/simple output.

### 3.3 Validate middleware

- Production Zod failures → `{ error: "Validation failed" }` (no `details`).
- Development still returns `flatten()` for DX.

### 3.4 Response shaping

- `nationalId` masked like bank accounts (`maskSecret`, last 4).
- Documents: `serializeDocument` omits `storageKey` on list/verify.
- Payroll salary GET/PATCH: `assertNotPeerHrRecord`.
- `updateEmployee` serializes with **target** user role (not viewer role).

### 3.5 Safer domain errors

- Payroll / workflow `HttpError`s use generic `publicMessage`s (no employee UUID / raw status in the client body).

### 3.6 Mailer

- Production: no disk outbox; log only recipient domain + subject.
- Dev: log basename only (not full path + email address string).

---

## 4. Attack demonstration

### Phase A — Vulnerable disclosure

| Vector | Evidence |
|---|---|
| Client error | Message with employee UUID + stack pointing at `payroll.service.ts` + Windows path |
| Log line | Plaintext `password`, `authorization`, `nationalId`, `baseSalary` |
| Employee JSON | Full NID, full bank account, leaked `baseSalary` on profile-shaped payload |

### Phase B — Hardened retest

| Vector | Result |
|---|---|
| Client 500 | `{ "error": "Internal server error" }` — no stack/path/UUID |
| Scrubbed log | All sensitive fields → `[REDACTED]` |
| Employee JSON | Masked NID/bank; **no** salary field |
| Public HttpError | Generic text without UUID |

Python demo + Node scrub/sanitize retest: **PASS**.

Reproduce:

```bash
python backend/scripts/info_disclosure_demo.py
cd backend && node scripts/info_disclosure_node_retest.js
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Production never returns stacks / paths / DB dumps | ✅ |
| Generic client messages; detail server-side only | ✅ |
| Role-shaped responses (NID masked; salary not on employee profile) | ✅ |
| Peer-HR cannot read peer salary | ✅ |
| Logs redact passwords, tokens, salary, NID | ✅ |
| Demo + retest | ✅ |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/middleware/errorHandler.ts` | Central handler + sanitize |
| `backend/src/middleware/validate.ts` | Prod Zod without details |
| `backend/src/lib/logger.ts` | Scrubbing format |
| `backend/src/lib/mailer.ts` | Safer production/dev logging |
| `backend/src/modules/employees/employees.service.ts` | Mask NID |
| `backend/src/modules/employees/employees.controller.ts` | Target-role serialize |
| `backend/src/modules/documents/documents.controller.ts` | Strip `storageKey` |
| `backend/src/modules/payroll/payroll.controller.ts` | Peer-HR guard |
| `backend/src/modules/payroll/payroll.service.ts` | Public error messages |
| `backend/src/lib/workflow.ts` | Public error messages |
| `backend/scripts/info_disclosure_*` | Demo + evidence |
| `Information_Disclosure_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Ensure `NODE_ENV=production` in deployed environments so Zod details and dev reset links stay off.
- Swap the outbox mailer for SES/SendGrid in production (handler already skips disk writes when `isProduction`).
- Managers still never receive salary via employee serializers; keep payroll routes role-gated.

**No commit was created. No new git/GitHub branch was created.**
