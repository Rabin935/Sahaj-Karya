# Business Logic Vulnerability — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Leave approval, task submission/review, payroll batch calculation & disbursement

---

## 1. Executive summary

Core HR workflows were audited for **out-of-order state transitions** and **client-trusted approval/money fields**. Employees already could not reach the leave decision route (role-gated), but managers could **self-approve leave**, any decider could **flip rejected → approved**, task reviewers could **re-approve terminal submissions**, and payroll lacked **maker-checker** plus a **webhook state machine**.

Fixes centralize transition rules in `backend/src/lib/workflow.ts`, force server-side status on create, ignore client amounts on payroll batch create, and enforce conditional DB updates. A lab demo showed the leave self-approval / illegal-transition / status-smuggling bypasses succeeding under vulnerable rules and failing after the fix.

| Workflow | Bypass class | Status |
|---|---|---|
| Leave | Self-approval, illegal transitions, status smuggling | **Fixed** |
| Tasks | Review flip without resubmit, self-review, resubmit of terminal tasks | **Fixed** |
| Payroll | Client amounts (already server-side), maker-checker, webhook skip | **Hardened** |

---

## 2. Audit findings

### 2.1 Leave approval

| Finding | Severity | Detail |
|---|---|---|
| L-1 Illegal transitions | High | `decideLeave` overwrote any status → allowed `rejected`→`approved` |
| L-2 Self-approval | High | Manager could approve their own leave (same `employeeId`) |
| L-3 Employee PATCH to approved | Info | **Not possible** — decision route requires manager/HR/admin |

### 2.2 Task submission / review

| Finding | Severity | Detail |
|---|---|---|
| T-2 Review flip | High | Non-pending submissions could be set to `approved` |
| T-3 Self-review | High | Manager could assign self → submit → approve |
| T-4 Resubmit terminal tasks | Medium | `approved`/`rejected` tasks accepted new submissions |
| T-1 Client `reviewStatus` on submit | Info | **Already blocked** by Zod (notes only) |

### 2.3 Payroll

| Finding | Severity | Detail |
|---|---|---|
| P-1 Client amounts on batch create | Info | **Already server-computed** via `computeNetPay` |
| P-3 No maker-checker | Medium–High | Same user could create + approve + disburse |
| P-4 Webhook state skip | High | Webhook could mark txn `success` while batch still `draft` |
| P-6 Disburse race | Low–Medium | Non-atomic status claim |

---

## 3. Implementation

### 3.1 Shared guards — `backend/src/lib/workflow.ts`

- `assertLeaveDecisionAllowed` — pending-only; block self-approval  
- `assertTaskSubmittable` — block terminal task resubmit  
- `assertSubmissionReviewAllowed` — pending submission + awaiting task; block self-review  
- `assertTaskNotSelfAssigned`  
- `assertPayrollApproveAllowed` / `assertPayrollDisburseAllowed` — maker-checker  

### 3.2 Leave

- Create always sets `status: "pending"` (never from body)  
- Zod `.strict()` rejects smuggled `status` / `approvedBy`  
- Decision uses guards + `updateMany({ where: { status: "pending" } })`  

### 3.3 Tasks

- Create forces `status: "pending"`; no self-assignment  
- Submit only for `pending|in_progress|submitted`; forces `reviewStatus: "pending"`  
- Review only for pending submissions on `submitted|in_progress` tasks; no self-review  
- Conditional `updateMany` on pending reviewStatus  

### 3.4 Payroll

- `createBatchSchema.strict()` — period only; amounts never from client  
- `approveBatch(id, approverId)` — draft-only; `approver ≠ runBy`; persists `approvedBy`  
- `disburseBatch(id, disburserId)` — atomic claim to `disbursing`; `disburser ≠ runBy` (first disburse) and `≠ approvedBy`  
- Webhook accepts updates only when batch is `disbursing|partial_failure` and txn is `pending|failed`; success is idempotent  

Schema/migration: `payroll_batches.approved_by`  
(`prisma/migrations/20260723140000_payroll_batch_approved_by/`)

Apply with: `npx prisma migrate deploy` (or `db push`) before using maker-checker in a live DB.

---

## 4. Attack demonstration

**Primary bypass:** leave status smuggling + self-approval + illegal `rejected`→`approved` transition.

### Phase A — Vulnerable (exploit)

| Step | Result |
|---|---|
| Create leave with `status: "approved"` | **Accepted** as approved |
| Manager decides on own pending leave → approved | **Succeeded** |
| Decide `rejected` → `approved` | **Succeeded** |
| Task `rejected` → `approved` without resubmit | **Succeeded** |
| Payroll batch body `{ amount: 999999 }` | **Trusted** |

### Phase B — Hardened (retest)

| Step | Result |
|---|---|
| Create with `status: "approved"` | Forced **pending** |
| Self-approve | **Rejected** |
| `rejected`→`approved` | **Rejected** |
| Legitimate manager decision on another employee | **Allowed** |
| Task review flip | **Rejected** |
| Client payroll amount | **Rejected** (strict schema) |
| Period-only payroll create | **Server-computed amount** |

Node guard retest: **PASS**.

Reproduce:

```bash
python backend/scripts/business_logic_demo.py
cd backend && node scripts/business_logic_node_retest.js
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| State transitions validated server-side | ✅ workflow.ts + conditional updates |
| Caller role / self-action checks | ✅ leave & task self-approve/review blocked |
| Monetary fields not trusted from client | ✅ batch create period-only; `computeNetPay` |
| Approval fields not trusted from client | ✅ create forces pending; review pending-only |
| Bypass demo + retest | ✅ evidence JSON |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/lib/workflow.ts` | New state-machine guards |
| `backend/src/modules/leave/*` | Pending-only decide; strict create |
| `backend/src/modules/tasks/*` | Submit/review/self-assign guards |
| `backend/src/modules/payroll/payroll.service.ts` | Maker-checker + atomic disburse |
| `backend/src/modules/payroll/payroll.controller.ts` | Pass actor ids |
| `backend/src/modules/payroll/webhook.routes.ts` | Batch/txn state checks |
| `backend/src/modules/payroll/payroll.schemas.ts` | Strict period-only batch |
| `backend/prisma/schema.prisma` | `PayrollBatch.approvedBy` |
| `backend/scripts/business_logic_*` | Demo + evidence |
| `Business_Logic_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Apply the `approved_by` migration before production maker-checker writes.  
- Salary PATCH by HR remains an authorized privileged action; maker-checker on payroll payout reduces single-actor cash-out risk.  
- Optional next step: explicit “reopen leave/task” endpoints instead of silent re-decision.

**No commit was created. No new git/GitHub branch was created.**
