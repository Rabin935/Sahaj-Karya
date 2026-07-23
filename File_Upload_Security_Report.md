# File Upload Security Implementation Report — Sahaj-Karya

**Date:** 23 July 2026  
**Working branch:** `security` (no new git/GitHub branch created; changes left uncommitted)  
**Scope:** Document uploads (IDs, contracts, certificates) and task submission attachments

---

## 1. Executive summary

File upload paths in Sahaj-Karya were audited and hardened. Uploads now require **magic-byte content sniffing** (`file-type`), an **extension allow-list** (plus rejection of dangerous embedded extensions such as `.php`), **UUID object keys** (never the client filename), storage under a **private non-static directory**, and downloads only via **short-lived signed URLs** minted after an authorization check. Task submission downloads were aligned with the same signed-URL model used for documents.

A lab demo showed that a deliberately weakened uploader (trust client MIME/name + public `/uploads/` path) accepted disguised non-image payloads and a `.php.jpg` double-extension name. After the fix, those uploads are **rejected**, while a legitimate PNG is accepted and stored privately behind a signed URL.

| Control | Before (gap / incomplete) | After |
|---|---|---|
| MIME validation | Magic sniff present; no filename extension allow-list | Magic sniff + extension allow-list + dangerous-ext reject |
| File size limit | `MAX_UPLOAD_MB` (default 10) via multer | Unchanged (confirmed) |
| Client filename trust | Original name stored as-is; returned `storageKey` | Sanitized display name; UUID only on disk; no `storageKey` in upload response |
| Private storage | UUID under `UPLOAD_DIR`, no `express.static` | Confirmed + path-traversal guards on keys |
| Signed URLs | Documents yes; task files streamed with Bearer | Documents + task submissions both mint `/api/files/:token` |

---

## 2. Audit findings

### 2.1 Endpoints

| Endpoint | Purpose |
|---|---|
| `POST /api/documents/upload` | Employee/HR document upload (ID, contract, certificate, …) |
| `POST /api/tasks/:id/submissions` | Optional task deliverable file |
| `GET /api/documents/:id/signed-url` | Authz then mint download token |
| `GET /api/tasks/:id/submissions/:subId/file` | Authz then mint download token (now JSON signed URL) |
| `GET /api/files/:token` | Byte delivery via short-lived JWT |

Multer (`middleware/upload.ts`) uses **memory storage** and enforces `limits.fileSize = MAX_UPLOAD_MB` (default **10 MB**). Client `Content-Type` is never used as the sole gate.

### 2.2 Gaps addressed this pass

1. **Extension allow-list** — previously only sniffed MIME mattered; `shell.php.jpg` with real image bytes could slip past.
2. **Task downloads** — streamed raw bytes under session auth without signed URLs / Content-Type.
3. **Upload response leaked `storageKey`** — not a public path, but unnecessary object-key disclosure.
4. **Unsanitized `originalName`** in `Content-Disposition` — now sanitized and forced to sniffed extension.

### 2.3 Already strong (confirmed)

- Magic-byte sniffing via `file-type` before disk write  
- UUID rename (`buildStorageKey`)  
- No `express.static` mount of `uploads/`  
- Document signed JWT download tokens with TTL (`SIGNED_URL_TTL_MIN`, default 10 minutes)  
- Auth / ownership checks before minting document URLs  

---

## 3. Implementation

### 3.1 `backend/src/lib/fileValidation.ts`

- Allow-list MIME → extensions: PNG, JPEG, WEBP, GIF, PDF  
- Reject dangerous extensions anywhere in the client name (`.php`, `.html`, `.js`, `.exe`, …)  
- Require final extension to match sniffed type  
- `sanitizeOriginalName()` for safe display names  
- `sniffStoredUpload()` for re-validation when minting task download tokens  

### 3.2 `backend/src/lib/storage.ts`

- UUID keys; reject `..` / path separators  
- Generalized `signDownloadToken({ resourceType, resourceId, storageKey, mimeType, downloadName })` for **document** and **task_submission**  
- HS256 algorithm pin on download JWTs  

### 3.3 Controllers & routes

- Documents: `assertSafeUpload(buffer, originalname)`; store sanitized name; response omits `storageKey`  
- Tasks: same upload gate; `getSubmissionFile` returns `{ url, expiresInSeconds }` instead of raw bytes  
- `files.routes.ts`: verifies token, checks DB ownership of key, sets `Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`  

### 3.4 Frontend

- `openSubmissionFile` mints a signed URL then opens `/api/files/:token` (same pattern as documents)  
- Upload result type no longer expects `storageKey`  

---

## 4. Attack demonstration

**Harnesses:** `backend/scripts/upload_security_demo.py`, `backend/scripts/upload_node_retest.js`  
**Payloads:** inert lab markers only (no real webshell/HTML exploit code), renamed with image extensions to simulate disguise attacks.

### Phase A — Vulnerable config (exploit)

Trust client filename + MIME, store under original name, expose `/uploads/<name>`:

| Upload | Result |
|---|---|
| `shell.jpg` (non-image bytes) | **Accepted**, directly readable |
| `cert.png` (non-image bytes) | **Accepted**, directly readable |
| `photo.php.jpg` (non-image bytes) | **Accepted**, directly readable |
| `id-card.php.jpg` (valid PNG bytes) | **Accepted**, directly readable |

### Phase B — Hardened retest

| Upload | Result |
|---|---|
| `shell.jpg` | **REJECTED** — magic-byte / MIME allow-list |
| `cert.png` | **REJECTED** — magic-byte / MIME allow-list |
| `photo.php.jpg` | **REJECTED** — magic-byte / MIME allow-list |
| `id-card.php.jpg` (valid PNG) | **REJECTED** — dangerous extension `.php` |
| `id-card.png` (valid PNG) | **ACCEPTED** — UUID private store + signed URL only |

Node `file-type` retest: **PASS**.

Reproduce:

```bash
python backend/scripts/upload_security_demo.py
cd backend && node scripts/upload_node_retest.js
```

---

## 5. Verification checklist

| Requirement | Status |
|---|---|
| Magic-byte content sniffing | ✅ `file-type` in `assertSafeUpload` |
| Extension allow-list | ✅ MIME↔ext map + dangerous-ext reject |
| Rename to random UUID | ✅ `buildStorageKey()` |
| Private bucket / no direct public path | ✅ no static mount; keys path-safe |
| Short-lived signed URLs after auth | ✅ documents + task submissions |
| File size limit | ✅ multer `MAX_UPLOAD_MB` |
| Disguised script/HTML rejected | ✅ demonstrated |
| Legitimate file only via signed URL | ✅ demonstrated |

---

## 6. Files touched

| Path | Change |
|---|---|
| `backend/src/lib/fileValidation.ts` | Magic + extension allow-list + sanitize |
| `backend/src/lib/storage.ts` | Generalized signed download tokens |
| `backend/src/middleware/upload.ts` | Comments / size limit confirmed |
| `backend/src/modules/documents/documents.controller.ts` | Safe name; no storageKey leak |
| `backend/src/modules/documents/files.routes.ts` | Document + task token serve |
| `backend/src/modules/tasks/tasks.controller.ts` | Signed URL mint for files |
| `frontend/src/lib/api/documents.ts` | Upload result type |
| `frontend/src/lib/api/tasks.ts` | Signed URL open flow |
| `backend/scripts/upload_security_demo.py` | Attack / retest evidence |
| `backend/scripts/upload_node_retest.js` | file-type retest |
| `File_Upload_Security_Report.md` / `.pdf` | This report |

---

## 7. Residual notes

- Download JWTs are **time-limited** (not single-use). Add `jti` + Redis burn-after-read if one-time links are required.  
- `Secure` cookie flags for auth sessions remain production-gated; signed file URLs themselves are bearer tokens in the path — keep TTL short and rate-limit `/api/files` (already present).  
- Payslips are server-generated `text/plain` documents and bypass the user-upload sniff by design.

**No commit was created. No new git/GitHub branch was created.**
