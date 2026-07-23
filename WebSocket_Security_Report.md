# WebSocket Security — Implementation Report (Sahaj-Karya)

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch; changes left uncommitted)  
**Scope:** Socket.IO realtime notifications for task updates and payroll status — handshake JWT auth, Origin allow-list (CSWSH), role/sector room scoping

---

## 1. Executive summary

Sahaj-Karya previously had **no WebSocket / Socket.IO surface** (payroll “realtime” was REST polling every 1.5s while `disbursing`). This pass adds a Socket.IO notification layer and hardens it against the three classic socket risks:

| Control | Vulnerable pattern (demo) | Hardened production |
|---|---|---|
| Handshake auth | No JWT; client-supplied identity | Same `verifyAccessToken` (HS256) as REST |
| Origin | Reflect any Origin | Allow-list: `CLIENT_ORIGIN` / `APP_URL` / `SOCKET_ALLOWED_ORIGINS` |
| Rooms | Client `join` any room name | Server assigns `user:`, `sector:`, `role:hr_payroll` from JWT only |
| Payroll events | Delivered to any joiner of HR room | Emit only to `role:hr_payroll` (hr_staff/admin) |
| Task events | — | Emit to assignee `user:` + task `sector:` only |

Unauthenticated and wrong-origin sockets are rejected. Employees cannot join the payroll room or receive payroll events. Cross-sector managers do not receive another sector’s task events.

---

## 2. Audit findings

### 2.1 Pre-existing state

- No `socket.io` / `ws` dependencies, no server handshake, no frontend client.
- Payroll UI: `refetchInterval: 1500` while batch status is `disbursing`.
- Tasks: React Query invalidation after mutations (no push).
- Gateway updates: HMAC webhook over HTTP, not sockets.
- Nginx: `Connection ""` only — no WebSocket upgrade map.

### 2.2 Gaps demonstrated (insecure lab mode)

With `mode: "insecure"` (isolated demo only; never production):

1. Connection without a JWT succeeded.
2. Evil Origin `https://evil-attacker.example` was accepted.
3. Attacker joined `role:hr_payroll` and `user:victim-hr-user` via client `join`.
4. Attacker received a `payroll:status` event including sensitive batch metadata.

---

## 3. Implementation

### 3.1 Secure Socket.IO server

- `backend/src/realtime/socket.ts` — `attachRealtime(httpServer)` on the Node HTTP server (`server.ts`).
- Handshake extracts Bearer token from `handshake.auth.token` (preferred) or `Authorization` header.
- Token verified with **`verifyAccessToken`** (same HS256 allow-list as REST).
- `allowRequest` + CORS `origin` callback enforce the Origin allow-list.
- On connect, server joins only `authorizedRoomsFor(payload)` and emits `subscribed`.
- Client `join` for unauthorized rooms → `error` with `ROOM_FORBIDDEN`.

### 3.2 Room model

| Room | Who | Purpose |
|---|---|---|
| `user:{userId}` | That user only | Personal task inbox |
| `sector:{sectorId}` | Users whose JWT `sectorId` matches | Sector task board |
| `role:hr_payroll` | `hr_staff` / `admin` only | Payroll batch status |

Helpers: `backend/src/realtime/rooms.ts`.

### 3.3 Event emitters

- `emitTaskStatus` → assignee `user:` + task `sector:` (`notify.ts`).
- `emitPayrollStatus` → **only** `role:hr_payroll` (never sector/public).
- Wired from task create/submit/review and payroll approve/disburse/webhook.

### 3.4 Ops

- Nginx: `map $http_upgrade` + `Upgrade` / `Connection` proxy headers.
- `.env.example`: `SOCKET_ALLOWED_ORIGINS`, `SOCKET_INSECURE_DEMO` (demos only).

---

## 4. Attack demonstration

### Phase A — Vulnerable (insecure lab)

| Check | Result |
|---|---|
| Connect without JWT | **Allowed** |
| Evil Origin | **Accepted** |
| Join `role:hr_payroll` | **Succeeded** |
| Join foreign `user:` room | **Succeeded** |
| Receive `payroll:status` | **Received** (incl. batch id / period / netTotal) |

### Phase B — Hardened

| Check | Result |
|---|---|
| Unauthenticated connect | **Rejected** (`Authentication required`) |
| Valid JWT + evil Origin | **Rejected** |
| Employee rooms | `user:…`, `sector:…` only (no HR room) |
| Employee `join` HR room | **`ROOM_FORBIDDEN`** |
| Employee receives payroll event | **No** |
| HR receives payroll event | **Yes** |
| Design manager gets Dev sector task | **No** |
| Dev manager gets Dev sector task | **Yes** |

Lab evidence: `backend/scripts/websocket_security_demo_evidence.json` — **PASS**.  
Room-helper retest: `backend/scripts/websocket_node_retest_evidence.json` — **PASS**.

Reproduce:

```bash
cd backend
node scripts/websocket_node_retest.js
npx tsx scripts/websocket_security_demo.ts
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Every socket authenticated with same JWT validation as REST at handshake | ✅ |
| Origin validated against allow-list (CSWSH defense) | ✅ |
| Users only join rooms scoped to their role / sector | ✅ |
| Sensitive payroll events not broadcast to unauthorized rooms | ✅ |
| Unauthenticated / wrong-role demo shows gap then fix | ✅ |
| Retest confirms rejection + scoped delivery | ✅ |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/package.json` / lock | Added `socket.io`, `socket.io-client` (dev) |
| `backend/src/server.ts` | HTTP server + `attachRealtime` |
| `backend/src/realtime/socket.ts` | Secure (and demo-insecure) Socket.IO |
| `backend/src/realtime/rooms.ts` | Room naming + authorization |
| `backend/src/realtime/notify.ts` | Scoped emits |
| `backend/src/modules/tasks/tasks.controller.ts` | Emit on create/submit/review |
| `backend/src/modules/payroll/payroll.service.ts` | Emit on approve/disburse |
| `backend/src/modules/payroll/webhook.routes.ts` | Emit on gateway callback |
| `backend/src/lib/logger.ts` | Preserve winston symbols after redact (colorize) |
| `backend/.env.example` | Socket origin / demo flags |
| `deploy/nginx/sahajkarya.conf` | WebSocket upgrade proxy |
| `backend/scripts/websocket_security_demo.ts` | Before/after lab |
| `backend/scripts/websocket_node_retest.js` | Room ACL retest |
| `WebSocket_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Frontend still polls payroll while `disbursing`; a Socket.IO client can be added later using `auth: { token }` and the `subscribed` rooms — no client-driven joins required.
- `SOCKET_INSECURE_DEMO=1` must never be set in production (`attachRealtime` already refuses insecure mode when `NODE_ENV=production`).
- Prefer `handshake.auth.token` over query-string tokens (query tokens can leak via access logs).
