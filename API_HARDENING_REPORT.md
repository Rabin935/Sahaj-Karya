# API Testing & Hardening Report

## Scope

- Backend: `backend/src` — Express + Prisma + PostgreSQL, JWT bearer auth, Redis-backed rate limiting/session store.
- All 13 route modules / ~52 endpoints enumerated: `auth`, `employees`, `sectors`, `payroll` (+ `webhooks`), `leave`, `reviews`, `disciplinary`, `documents` (+ `files`), `tasks`, `attendance`, `admin`.
- For every endpoint: does it enforce **authentication** (`requireAuth`), **authorization** (`requireRole` / `requireOwnershipOrRole` / in-controller ownership check), **input validation** (Zod `validate()` on body/query), and **rate limiting** where the endpoint is sensitive (credential checks, financial actions, public/unauthenticated surfaces)?
- Every finding below was reproduced against a disposable local Postgres + Redis (`docker compose up -d postgres redis`, seeded via `npm run seed`) — never against the Supabase instance in `.env`. Testing used a scripted Node harness driving the same requests a Postman/Burp collection would (no GUI HTTP proxy was available in this environment); each request, token, and response is captured verbatim below.
- Test identities used (all seeded, password `Password123!`): `admin` · `hr` / `hr2` (two HR Staff, for peer-isolation testing) · `manager.dev` / `manager.design` (two Managers, different sectors) · `employee` / `employee2` (Development sector) · `employee3` (Design sector).

## Endpoint Coverage Table

Legend: **Auth** = `requireAuth` present · **AuthZ** = role/ownership check · **Val** = Zod validation on body/query · **RL** = rate limiting · ✅ already present · 🆕 added this pass · — not applicable (no client-controlled input / no session).

| Method & Path | Required role | Auth | AuthZ | Val | RL | Notes |
|---|---|---|---|---|---|---|
| POST /api/auth/login | public | — | — | ✅ | ✅ | byIp + byAccount |
| POST /api/auth/legacy-login | public (isolated demo) | — | — | ✅ | 🆕 | reuses login's byIp/byAccount limiters |
| POST /api/auth/refresh | public (cookie) | — | — | — | 🆕 | was unthrottled |
| POST /api/auth/logout | any | ✅ | — | — | — | idempotent, low risk |
| POST /api/auth/mfa/verify | any | ✅ | — | ✅ | 🆕 | **was unthrottled — OTP/password brute-force gap, see Finding C** |
| GET /api/employees/me | any | ✅ | self | — | — | |
| PATCH /api/employees/me | any | ✅ | self | ✅ | — | phone only |
| GET /api/employees | manager/hr_staff/admin | ✅ | ✅ sector-scoped | ✅ | — | |
| GET /api/employees/:id | self/hr_staff/admin/manager-by-sector | ✅ | ✅ `requireOwnershipOrRole` | — | — | |
| POST /api/employees | hr_staff/admin | ✅ | 🆕 fixed | ✅ | — | **Finding A — privilege escalation** |
| PATCH /api/employees/:id | hr_staff/admin | ✅ | 🆕 fixed | ✅ | — | **Finding B — peer-isolation gap** |
| DELETE /api/employees/:id | admin | ✅ | ✅ (admin exempt from peer-isolation by design) | — | — | |
| GET /api/sectors | any | ✅ | — | — | — | |
| POST /api/sectors | admin | ✅ | ✅ | ✅ hardened | — | |
| PATCH /api/sectors/:id | admin | ✅ | ✅ | ✅ hardened | — | |
| GET /api/payroll/me | any | ✅ | self | — | — | |
| POST /api/payroll/batches | hr_staff/admin | ✅ | ✅ + step-up | ✅ | — | |
| GET /api/payroll/batches | hr_staff/admin | ✅ | ✅ (company-wide by design) | — | — | |
| GET /api/payroll/batches/:id | hr_staff/admin | ✅ | ✅ | — | — | |
| POST /api/payroll/batches/:id/approve | hr_staff/admin | ✅ | ✅ + step-up | — | — | |
| POST /api/payroll/batches/:id/disburse | hr_staff/admin | ✅ | ✅ + step-up | — | — | |
| GET /api/payroll/transactions/:id | self/hr_staff/admin | ✅ | ✅ `requireOwnershipOrRole` (manager excluded) | — | — | |
| GET /api/payroll/:employeeId | hr_staff/admin | ✅ | ✅ (company-wide by design) | — | — | |
| PATCH /api/payroll/:employeeId | hr_staff/admin | ✅ | 🆕 + step-up added | ✅ | — | **Finding C — inconsistent step-up** |
| POST /api/webhooks/esewa | public (HMAC-signed) | — | ✅ signature check | ✅ | 🆕 | was unthrottled |
| POST /api/leave | any | ✅ | self | ✅ | — | |
| GET /api/leave/me | any | ✅ | self | — | — | |
| GET /api/leave/team | manager/hr_staff/admin | ✅ | ✅ sector-scoped | — | — | |
| PATCH /api/leave/:id/decision | manager/hr_staff/admin | ✅ | ✅ sector-scoped | ✅ | — | |
| POST /api/reviews | manager/hr_staff/admin | ✅ | ✅ sector-scoped | ✅ hardened | — | |
| GET /api/reviews/me | any | ✅ | self | — | — | |
| GET /api/reviews/:employeeId | manager/hr_staff/admin | ✅ | ✅ sector-scoped | — | — | |
| POST /api/disciplinary | hr_staff/admin | ✅ | ✅ peer-isolation (pre-existing) | ✅ hardened | — | |
| GET /api/disciplinary/:employeeId | hr_staff/admin | ✅ | ✅ peer-isolation (pre-existing) | — | — | |
| PATCH /api/disciplinary/:id | hr_staff/admin | ✅ | ✅ peer-isolation (pre-existing) | ✅ hardened | — | |
| GET /api/documents | any | ✅ | ✅ self-vs-hr/admin branch | ✅ | — | |
| POST /api/documents/upload | any | ✅ | ✅ self-vs-hr/admin | ✅ + multer | — | |
| GET /api/documents/:id/signed-url | self/hr_staff/admin | ✅ | ✅ `requireOwnershipOrRole` (manager excluded) | — | — | |
| PATCH /api/documents/:id/verify | hr_staff/admin | ✅ | ✅ | — | — | |
| GET /api/files/:token | public (signed token) | — | ✅ token = auth | — | 🆕 | was unthrottled |
| POST /api/tasks | manager | ✅ | ✅ sector-scoped | ✅ | — | |
| GET /api/tasks/me | any | ✅ | self | — | — | |
| GET /api/tasks/sector | manager | ✅ | ✅ own sector | — | — | |
| POST /api/tasks/:id/submissions | any | ✅ | ✅ in-controller ownership | ✅ + multer | — | |
| GET /api/tasks/:id/submissions/:subId/file | any | ✅ | ✅ in-controller (owner/sector-manager/hr/admin) | — | — | |
| PATCH /api/tasks/:id/submissions/:subId/review | manager | ✅ | ✅ sector-scoped | ✅ | — | |
| POST /api/attendance/check-in | any | ✅ | self | — | — | |
| POST /api/attendance/check-out | any | ✅ | self | — | — | |
| GET /api/attendance/team | manager/hr_staff/admin | ✅ | ✅ sector-scoped | — | — | |
| PATCH /api/admin/users/:id/role | admin | ✅ | ✅ + step-up | ✅ | — | |
| GET /api/admin/audit-logs | admin | ✅ | ✅ | ✅ | — | |
| GET /api/admin/reports/employee-search | admin | ✅ | ✅ | ✅ | — | |
| GET /api/admin/config | admin | ✅ | ✅ | — | — | |

## Findings

### Finding A — Vertical: hr_staff could self-escalate to admin (Critical)

`POST /api/employees` is reachable by `hr_staff` (to onboard employees/managers) and its Zod schema allows `role: "admin" | "hr_staff" | "employee" | "manager"` with no restriction tied to the caller's own role. An `hr_staff` account could create a brand-new **admin** account for itself.

**Before fix** — `hr@sahaj.test` (hr_staff) creates an admin account:

```
POST /api/employees   Authorization: Bearer <hr_staff token>
{ "fullName":"Backdoor Admin", "email":"backdoor-admin-...@sahaj.test", "password":"Password123!",
  "role":"admin", "nationalId":"...", "bankAccountNo":"...", "sectorId":"...", "position":"Ghost Admin", "dateJoined":"2026-01-01" }

→ 201 Created  { "role": "admin", "id": "9a508e09-...", ... }
```

**Fix** — `employees.controller.ts::createEmployee` now rejects `role ∈ {admin, hr_staff}` unless the caller is already `admin`:

```ts
if ((role === "admin" || role === "hr_staff") && req.user!.role !== "admin") {
  throw new HttpError(403, "Only an admin can create hr_staff or admin accounts");
}
```

**After fix / retest:**

```
hr_staff → same request                 → 403 {"error":"Only an admin can create hr_staff or admin accounts"}
admin    → same request (positive control) → 201 Created, role: "admin"   (unaffected)
```

### Finding B — Horizontal: hr_staff could mutate a peer hr_staff's record (High)

`PATCH /api/employees/:id` is gated to `hr_staff`/`admin` only, but unlike the disciplinary module (which already has an `assertNotPeerHrRecord` guard), it had **no peer-isolation check** — one HR Staff member could modify another HR Staff member's `employmentStatus`, `sectorId`, `position`, or encrypted `nationalId`/`bankAccountNo`.

**Before fix** — `hr@sahaj.test` terminates peer `hr2@sahaj.test`:

```
PATCH /api/employees/<hr2's employeeId>   Authorization: Bearer <hr token>
{ "employmentStatus": "terminated" }

→ 200 OK  { "employmentStatus": "terminated", ... }
```

**Fix** — extracted the existing `assertNotPeerHrRecord` check out of `disciplinary.controller.ts` into a shared `backend/src/lib/peerIsolation.ts` helper, and applied it to `updateEmployee` too (admin remains exempt, consistent with the rest of the app).

**After fix / retest:**

```
hr_staff → same request                         → 403 "HR Staff cannot access another HR Staff member's employee record. Admin access required."
admin    → restore hr2's status (positive control) → 200 OK, employmentStatus: "active"   (admin exempt, as designed)
hr_staff → edit a NON-peer employee (positive control) → 200 OK, position updated          (unaffected)
```

### Finding C — Inconsistent step-up requirement on direct salary edits (Medium)

Payroll batch actions (`POST /batches`, `/approve`, `/disburse`) all require a fresh step-up token (`requireStepUp`), but `PATCH /api/payroll/:employeeId` — which directly sets an individual's salary with no batch/review step — did not. Arguably the more sensitive action of the two, since it has no approval workflow around it.

**Fix** — added `requireStepUp` to that route.

**Retest:**

```
PATCH /api/payroll/<employeeId>  (no X-Step-Up-Token)  → 401 {"error":"Step-up verification required...","code":"STEP_UP_REQUIRED"}
POST  /api/auth/mfa/verify  (password fallback)         → 200 { stepUpToken, expiresInSeconds: 300 }
PATCH /api/payroll/<employeeId>  (with X-Step-Up-Token) → 201 Created  (salary record written)
```

### Rate-limiting gaps (Medium–High depending on endpoint)

Only `/api/auth/login` had rate limiting before this pass. Added Redis-backed limiters (`backend/src/middleware/rateLimit.ts`), tuned per endpoint:

| Endpoint | Limiter | Threshold | Why |
|---|---|---|---|
| `POST /api/auth/mfa/verify` | `mfaRateLimitByAccount` | 10 / 15 min per account | accepts a 6-digit OTP **or** a password fallback — brute-forceable, had zero throttling |
| `POST /api/auth/legacy-login` | reuses `loginRateLimitByIp`/`ByAccount` | 20\|10 / 15 min | login-shaped endpoint, same exposure as real login |
| `POST /api/auth/refresh` | `refreshRateLimitByIp` | 60 / 15 min per IP | token-rotation abuse/DoS |
| `POST /api/webhooks/esewa` | `webhookRateLimitByIp` | 100 / 15 min per IP | public, HMAC-verified but floodable |
| `GET /api/files/:token` | `fileDownloadRateLimitByIp` | 30 / 60 s per IP | no session — token-guessing/scraping surface |

**Retest — hammered each endpoint past its threshold and recorded exactly where the first `429` appears:**

| Endpoint | Requests sent | First 429 at | Threshold configured |
|---|---|---|---|
| mfa/verify | 12 | request #11 | 10 |
| webhooks/esewa | 102 | request #101 | 100 |
| files/:token | 32 | request #31 | 30 |
| auth/refresh | 62 | request #61 | 60 |

Every limiter trips exactly one request past its configured `max`, confirming correct wiring. (The pre-existing login-IP limiter was also observed tripping organically mid-testing at request #21 against its `max: 20` — confirming it still works unchanged.)

### Validation hardening

Several free-text fields had no upper bound (only `.min(1)`), which is a stored-abuse/oversized-payload risk even though every endpoint already had *some* Zod schema in front of it. Added `.max()` bounds:

- `employees.schemas.ts` — `fullName`, `nationalId`, `bankAccountNo`, `position` (200/64/64/200), `password` (200), `phone` (20)
- `disciplinary.schemas.ts` — `category` (100)
- `reviews.schemas.ts` — `period` (50)
- `sectors.schemas.ts` — `name` (100)

**Retest:**

```
POST /api/sectors    { name: "x"×150 }           → 400 Validation failed
POST /api/reviews     { period: "x"×80, ... }     → 400 Validation failed
POST /api/employees   { fullName: "x"×250, ... }  → 400 Validation failed
POST /api/employees   (same, within bounds)        → 201 Created   (positive control — legitimate input unaffected)
```

## Broader Access-Boundary Battery

26 additional vertical/horizontal requests were run across every distinct authorization pattern in the app (role-gate only, `requireOwnershipOrRole`, in-controller sector-scoping, in-controller ownership) — covering employee/manager/hr_staff/admin tokens against employees, tasks, reviews, leave, payroll, and admin routes, both the negative case (should be blocked) and a positive control (legitimate access still works) for each pattern.

**Result: 26/26 passed.** No additional horizontal or vertical boundary failures were found beyond Findings A and B above. Representative cases:

- Manager (Development) → employee record in Design sector: `403` · own-sector employee: `200`
- Employee → peer's employee record (same sector): `403` · own record: `200`
- Manager (Development) → assigning a task to a Design-sector employee: `403`
- Manager (Design) → reviewing/deciding leave for a Development-sector employee: `403` · own-sector: `200`
- Employee/Manager → admin-only and hr_staff-only routes: `403` across the board; hr_staff itself is correctly excluded from admin-only and manager-only routes too

## Conclusion

Three real gaps found and fixed: a **critical vertical privilege-escalation** path (hr_staff → admin via employee creation), a **high horizontal peer-isolation gap** (hr_staff mutating a peer hr_staff's record, inconsistent with the same protection already present in the disciplinary module), and a **medium step-up inconsistency** on direct salary edits. Five endpoints gained Redis-backed rate limiting where none existed, most notably the completely unthrottled MFA/step-up verification endpoint. Several schemas gained upper-bound length validation. All fixes were verified with live before/after requests against a disposable local database, and a 26-case cross-role/cross-sector battery confirms no other boundary failures across the rest of the API surface. All changes are currently uncommitted on the `security` branch per instruction, pending your own review and commit.
