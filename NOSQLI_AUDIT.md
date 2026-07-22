# NoSQL / Operator Injection Audit

## Scope

- Backend source: `backend/src`
- Data-access layer: Prisma ORM (PostgreSQL). The backend has no MongoDB/Mongoose connector — Prisma's filter DSL is the relevant analogue, since it uses the same operator-object shape MongoDB does (`equals`, `not`, `in`, `gt`, `lt`, `contains`, `startsWith`, ...) for `where` clauses. A field that normally takes a scalar (e.g. `email: "x@y.com"`) will instead be interpreted as a filter operator if the client can smuggle an object into that field (e.g. `email: { "not": "" }`), which is the same class of bug as classic MongoDB operator injection (`{ "$ne": "" }`).
- Every controller/service file that reads `req.body` or `req.query` and passes a derived value into a Prisma `where` (or unguarded `data`) argument.

## Method

- Enumerated every route file under `backend/src/modules/**/*.routes.ts` and cross-referenced each handler against its controller to see whether a `validate()` (Zod) middleware runs before the handler touches `req.body`/`req.query`.
- Enumerated every Prisma call (`findMany`, `findFirst`, `findUnique`, `update`, `count`) that builds its `where`/`data` argument from a destructured request field, and checked whether that field is typed as a scalar Zod primitive (`z.string()`, `z.number()`, `z.enum()`, `z.coerce.date()`, etc.) or left as `z.any()`/`z.record()`/`.passthrough()`/no schema at all.
- Confirmed Express's query parser (`qs`, the Express 5 default) turns bracket-notation query strings like `?email[not]=` into nested objects (`{ email: { not: '' } }`), which is the delivery mechanism for this class of bug on GET endpoints; JSON bodies deliver the same shape natively on POST/PATCH.

## Result

Audit result: **clean in the real application flow, with one defense-in-depth gap.**

Every route that lets a client-controlled value reach a Prisma `where` clause is gated by a Zod schema applied via the `validate()` middleware (`backend/src/middleware/validate.ts`) *before* the controller runs:

| Route | Field(s) reaching `where` | Schema |
|---|---|---|
| `POST /api/auth/login` | `email`, `password` | `loginSchema` (`z.string().email()`, `z.string().min(1)`) |
| `GET /api/employees` | `sectorId`, `status`, `search` | `listEmployeesQuerySchema` |
| `GET /api/admin/audit-logs` | `actorId`, `action`, `from`, `to` | `auditLogQuerySchema` |
| `GET /api/admin/reports/employee-search` | `name` | `employeeSearchReportQuerySchema` |
| `GET /api/documents` | `employeeId`, `docType`, `isVerified` | `listDocumentsQuerySchema` |
| `PATCH /api/disciplinary/:id` | `status`, `category` (into `data`) | `updateCaseSchema` |
| `POST` / `PATCH /api/sectors` | body (into `data`) | `createSectorSchema` / `updateSectorSchema` |

None of the Zod object schemas in the codebase use `.passthrough()`, `z.any()`, `z.unknown()`, or `z.record()` — every field schema enforces a concrete primitive type. Since Zod's base-type check runs before any refinement, an attacker-supplied object (e.g. `{ "not": "" }`) fails type-checking (`Expected string, received object`) and the request is rejected with `400` before it ever reaches Prisma. This is why the classic `{"email": {"$gt": ""}}`-style login bypass does **not** work against `/api/auth/login` as it stands today.

## Gap identified

There is no **request-level sanitization layer** — the app relies entirely on each route remembering to attach the right Zod schema. There is nothing that structurally strips `$`-prefixed or dot-containing keys from `req.body`/`req.query`/`req.params` before they reach *any* handler, including future ones. A single new endpoint added later without a schema (or with a loosely-typed one) would be immediately exploitable, exactly as it was in the `employeeSearchReport` raw-SQL case on the `Sql-injection` branch before that endpoint was locked down.

## Flagged site (isolated demonstration)

To demonstrate the underlying primitive concretely (and per the assignment's request to show an actual bypass), an isolated endpoint `POST /api/auth/legacy-login` is added on this branch, deliberately mirroring a legacy/naive login pattern (`prisma.user.findFirst({ where: { email, passwordHash: password } })`) with **no** Zod validation in front of it. This endpoint is not wired into session/JWT issuance — it only proves that Prisma's `where` filters accept operator objects when a schema boundary is missing. It is remediated in the same branch after the exploit is captured. See `NOSQLI_DEMO.md`.
