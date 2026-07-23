# Insecure Deserialization — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Unsafe parsing of user-controlled objects, mass-assignment, prototype-pollution keys, schema strictness

---

## 1. Executive summary

Sahaj-Karya has **no classic RCE deserializers** (`eval`, `Function`, YAML/`node-serialize`). The real risks were **non-strict Zod** (unknown keys stripped silently), **`data: req.body` / `...rest` mass-assignment**, and a sanitize pass that did **not** drop `__proto__` / `constructor` / `prototype`.

Fixes: JSON reviver + hardened key stripper, **`.strict()` on every request schema** via `strictObject()`, allowlisted Prisma writes, and Zod validation after `JSON.parse` of password-reset KV blobs.

| Control | Before | After |
|---|---|---|
| Dangerous libs (`eval`/YAML/…) | Absent | Confirmed absent |
| Zod unknown keys | Mostly strip (no 400) | `.strict()` → 400 |
| Sanitize PP keys | Only `$` / `.` | Also `__proto__`, `constructor`, `prototype` |
| `express.json` | Plain parse | `safeJsonReviver` |
| Prisma updates | Some `data: req.body` | Field allowlists only |
| KV `JSON.parse` | Type cast | Reviver + Zod strict schema |

---

## 2. Audit findings

### 2.1 Clean

- No `eval`, `new Function`, `vm`, `yaml.load`, `node-serialize`, or `unserialize` in app source.
- Cookies carry opaque JWT strings (not structured JSON objects).
- Most mutating routes already ran `validate()` before controllers.

### 2.2 Gaps (pre-fix)

1. **Mass-assignment** — `disciplinary.controller` `data: req.body`; sectors `create/update({ data: req.body })`; employees `...rest` into Prisma.
2. **Non-strict schemas** — 21 Zod objects allowed unknown keys (silent strip).
3. **Sanitize** — did not remove prototype-pollution keys; `constructor` survived.
4. **passwordReset** — `JSON.parse(raw) as { userId }` with no schema.

---

## 3. Implementation

### 3.1 Parse / sanitize layer

- `safeJsonReviver` in `lib/sanitize.ts` — drops dangerous keys during `JSON.parse`.
- `express.json({ reviver: safeJsonReviver })` in `app.ts`.
- `stripInjectionKeys` builds **null-prototype** objects and removes `__proto__`, `prototype`, `constructor`, `$…`, and dotted keys.

### 3.2 Strict schemas

- `lib/strictSchema.ts` → `strictObject(shape)` = `z.object(shape).strict()`.
- Applied to **all** request schemas (auth, employees, sectors, disciplinary, payroll, admin, documents, reviews, leave, tasks).
- Password-reset KV payload: `passwordResetTokenPayloadSchema` after parse.

### 3.3 Mass-assignment hardening

| Site | Fix |
|---|---|
| Disciplinary update | Only `status`, `category` |
| Sector create/update | Only `name`, `headManagerId` |
| Employee update | Named fields only — no `...rest` |

### 3.4 Commit sequence mapping (work done, not git commits)

| Step | Action |
|---|---|
| audit | Mapped JSON.parse / non-strict schemas / `data: req.body` |
| poc | Demo payload with `__proto__`, `constructor`, `filedBy`, `employeeId` |
| fix | Reviver + strict Zod + allowlists |
| test | Retest confirms PP keys removed and extras rejected |

---

## 4. Attack demonstration

### Phase A — Vulnerable

Payload included `__proto__`, `constructor`, `filedBy`, `employeeId`, `status`.

| Check | Result |
|---|---|
| Weak sanitize | PP keys **survived** |
| `data: req.body` write | `filedBy` / `employeeId` **overwritten** by attacker |

### Phase B — Hardened

| Check | Result |
|---|---|
| Hardened sanitize | `__proto__` / `constructor` **removed** |
| `.strict()` with mass-assign keys | **Rejected** |
| `.strict()` with `isAdmin`/`role` | **Rejected** |
| Allowlisted Prisma write | `filedBy` / `employeeId` **unchanged** |

Python demo + Node Zod retest: **PASS**.

Reproduce:

```bash
python backend/scripts/deserialization_demo.py
cd backend && node scripts/deserialization_node_retest.js
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| No eval / Function / unsafe YAML deserializers on input | ✅ |
| Incoming payloads validated with strict schema | ✅ |
| Unexpected extra fields rejected | ✅ |
| PP-style keys stripped / rejected | ✅ |
| Mass-assignment blocked at controller | ✅ |
| Demo + retest | ✅ |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/lib/sanitize.ts` | PP key strip + reviver |
| `backend/src/lib/strictSchema.ts` | `strictObject` helper |
| `backend/src/app.ts` | JSON reviver |
| `backend/src/middleware/sanitizeInput.ts` | Updated docs |
| `backend/src/modules/**/*.schemas.ts` | All `.strict()` |
| `backend/src/modules/disciplinary/disciplinary.controller.ts` | Allowlist update |
| `backend/src/modules/sectors/sectors.routes.ts` | Allowlist create/update |
| `backend/src/modules/employees/employees.controller.ts` | No `...rest` |
| `backend/src/modules/auth/passwordReset.service.ts` | Parse + Zod |
| `backend/scripts/deserialization_*` | Demo + evidence |
| `Insecure_Deserialization_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Attendance endpoints ignore body by design (no schema needed).
- Keep using `strictObject` for any new route schemas.
- Redis-stored JSON must always be re-validated after `JSON.parse`.

**No commit was created. No new git/GitHub branch was created.**
