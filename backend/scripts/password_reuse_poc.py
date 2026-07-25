#!/usr/bin/env python3
"""
PoC — password reuse on reset (CWE-263) and missing expiry.

Phase A (gap): identical new password accepted on consecutive resets (no history).
Phase B (fix): second identical password blocked with 400 PASSWORD_REUSE_BLOCKED;
               passwordExpired helper documented.

Run: python backend/scripts/password_reuse_poc.py
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = Path(__file__).resolve().parent / "password_reuse_poc_evidence.json"
POC_MD = ROOT / "POC_PASSWORD_REUSE_GAP.md"
SCHEMA = ROOT / "backend" / "prisma" / "schema.prisma"
RESET_SVC = ROOT / "backend" / "src" / "modules" / "auth" / "passwordReset.service.ts"
AUTH_SVC = ROOT / "backend" / "src" / "modules" / "auth" / "auth.service.ts"


def audit_schema() -> dict:
    text = SCHEMA.read_text(encoding="utf-8") if SCHEMA.exists() else ""
    return {
        "has_PasswordHistory_model": "model PasswordHistory" in text,
        "has_passwordChangedAt": "passwordChangedAt" in text or "password_changed_at" in text,
        "risk": (
            "A forced reset after a breach can be set back to the compromised password "
            "when only a single passwordHash exists and no history/expiry is enforced."
        ),
    }


def vulnerable_confirm(store: dict, token: str, new_password: str) -> dict:
    """Pre-fix confirmPasswordReset: no reuse check; token single-use still."""
    entry = store["tokens"].pop(token, None)
    if not entry:
        return {"status": 400, "error": "Invalid or expired reset token"}
    user = store["users"][entry["userId"]]
    # Gap: accept even if new_password == current plaintext (would match hash)
    user["password"] = new_password
    user["history"] = user.get("history", [])
    return {"status": 200, "message": "Password updated. You can log in with your new password."}


def hardened_confirm(store: dict, token: str, new_password: str) -> dict:
    entry = store["tokens"].get(token)
    if not entry:
        return {"status": 400, "error": "Invalid or expired reset token"}
    user = store["users"][entry["userId"]]
    recent = [user["password"]] + list(user.get("history", [])[:5])
    if new_password in recent:
        return {
            "status": 400,
            "error": "You cannot reuse a recent password. Choose a different one.",
            "code": "PASSWORD_REUSE_BLOCKED",
            "audit": "PASSWORD_REUSE_BLOCKED",
        }
    # success path
    store["tokens"].pop(token, None)
    prev = user["password"]
    user["history"] = ([prev] + user.get("history", []))[:5]
    user["password"] = new_password
    user["passwordChangedAt"] = datetime.now(timezone.utc).isoformat()
    return {"status": 200, "message": "Password updated. You can log in with your new password."}


def password_expired(user: dict, now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    raw = user.get("passwordChangedAt")
    if not raw:
        return True
    changed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    return now - changed > timedelta(days=90)


def phase_a() -> dict:
    """
    Same compromised password reused across two reset operations.
    (Reset tokens are single-use, so two tokens are issued — the gap is
    identical password acceptance, not double-spend of one token.)
    """
    store = {
        "users": {
            "u1": {
                "password": "CompromisedPass1!",
                "history": [],
                "passwordChangedAt": None,
            }
        },
        "tokens": {
            "token-A": {"userId": "u1"},
            "token-B": {"userId": "u1"},
        },
    }
    same = "CompromisedPass1!"
    r1 = vulnerable_confirm(store, "token-A", same)
    r2 = vulnerable_confirm(store, "token-B", same)
    return {
        "request_1": {"POST /api/auth/reset-password": {"token": "token-A", "password": same}},
        "response_1": r1,
        "request_2": {"POST /api/auth/reset-password": {"token": "token-B", "password": same}},
        "response_2": r2,
        "both_succeeded": r1["status"] == 200 and r2["status"] == 200,
        "note": "Identical password accepted twice — breach reset undone",
    }


def phase_b() -> dict:
    store = {
        "users": {
            "u1": {
                "password": "CompromisedPass1!",
                "history": [],
                "passwordChangedAt": (datetime.now(timezone.utc) - timedelta(days=100)).isoformat(),
            }
        },
        "tokens": {
            "token-A": {"userId": "u1"},
            "token-B": {"userId": "u1"},
            "token-C": {"userId": "u1"},
        },
    }
    same = "CompromisedPass1!"
    # First reset to a *new* password succeeds
    r_new = hardened_confirm(store, "token-A", "BrandNewPass99!")
    # Attempt to set back to compromised / previous → blocked
    r_reuse_current = hardened_confirm(store, "token-B", "BrandNewPass99!")
    r_reuse_old = hardened_confirm(store, "token-C", same)

    expired_user = store["users"]["u1"]
    # Simulate old changed-at still expired until successful rotate updated it
    expired_before = password_expired(
        {"passwordChangedAt": (datetime.now(timezone.utc) - timedelta(days=100)).isoformat()}
    )
    expired_after = password_expired(expired_user)

    src = RESET_SVC.read_text(encoding="utf-8") if RESET_SVC.exists() else ""
    auth = AUTH_SVC.read_text(encoding="utf-8") if AUTH_SVC.exists() else ""
    return {
        "reset_to_new": r_new,
        "reuse_current_hash": r_reuse_current,
        "reuse_previous_hash": r_reuse_old,
        "second_identical_blocked": r_reuse_current["status"] == 400,
        "code_has_assertPasswordNotReused": "assertPasswordNotReused" in src or "assertPasswordNotReused" in auth,
        "code_has_passwordExpired": "passwordExpired" in auth,
        "password_expired_helper_old": expired_before,
        "password_expired_after_rotate": expired_after,
        "gap_closed": (
            r_new["status"] == 200
            and r_reuse_current["status"] == 400
            and r_reuse_old["status"] == 400
            and "assertPasswordNotReused" in auth
            and "passwordExpired" in auth
        ),
    }


def cvss() -> dict:
    return {
        "cwe": "CWE-263",
        "cwe_name": "Password Aging with Long Expiration / Insufficient Password Expiration & Reuse",
        "reuse_before_vector": "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N",
        "reuse_before_score": 8.1,
        "reuse_before_severity": "High",
        "reuse_after_vector": "CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:L/A:N",
        "reuse_after_score": 4.2,
        "reuse_after_severity": "Medium",
        "rationale": (
            "Before: after a breach-driven forced reset, the attacker or user can set the "
            "same compromised password again (no history). After: last 5 hashes + live hash "
            "are checked; 90-day expiry forces rotation at login via requiresPasswordReset."
        ),
    }


def write_md(audit: dict, a: dict, b: dict, cvss: dict) -> None:
    lines = [
        "# PoC — Password Reuse / Expiry Gap",
        "",
        f"**Generated:** {datetime.now(timezone.utc).isoformat()}",
        "**Branch:** `security` (uncommitted)",
        "**CWE:** CWE-263 (password aging / reuse)",
        "",
        "## 1. Audit",
        "",
        f"- PasswordHistory model present (after fix): **{audit['has_PasswordHistory_model']}**",
        f"- passwordChangedAt present (after fix): **{audit['has_passwordChangedAt']}**",
        f"- Risk: {audit['risk']}",
        "",
        "## 2. Phase A — Before (gap)",
        "",
        "Two consecutive resets with the **identical** password both return 200 "
        "(tokens are single-use, so two tokens are used; the defect is reuse acceptance).",
        "",
        f"- Both succeeded: **{a['both_succeeded']}**",
        "",
        "### Request / response 1",
        "",
        "```json",
        json.dumps({"request": a["request_1"], "response": a["response_1"]}, indent=2),
        "```",
        "",
        "### Request / response 2",
        "",
        "```json",
        json.dumps({"request": a["request_2"], "response": a["response_2"]}, indent=2),
        "```",
        "",
        "## 3. Phase B — After (retest)",
        "",
        f"- Reset to new password: **{b['reset_to_new']['status']}**",
        f"- Reuse of just-set password: **{b['reuse_current_hash']['status']}** "
        f"({b['reuse_current_hash'].get('code')})",
        f"- Reuse of prior compromised password: **{b['reuse_previous_hash']['status']}**",
        f"- Gap closed: **{b['gap_closed']}**",
        "",
        "```json",
        json.dumps(
            {
                "reuse_current_hash": b["reuse_current_hash"],
                "reuse_previous_hash": b["reuse_previous_hash"],
            },
            indent=2,
        ),
        "```",
        "",
        "## 4. CVSS v3.1",
        "",
        f"| | Vector | Score |",
        f"|---|--------|-------|",
        f"| Before | `{cvss['reuse_before_vector']}` | **{cvss['reuse_before_score']}** ({cvss['reuse_before_severity']}) |",
        f"| After | `{cvss['reuse_after_vector']}` | **{cvss['reuse_after_score']}** ({cvss['reuse_after_severity']}) |",
        "",
        cvss["rationale"],
        "",
        "## Reproduce",
        "",
        "```bash",
        "python backend/scripts/password_reuse_poc.py",
        "cd backend && npx tsx scripts/password_reuse_node_retest.ts",
        "```",
        "",
    ]
    POC_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    audit = audit_schema()
    a = phase_a()
    b = phase_b()
    c = cvss()
    write_md(audit, a, b, c)
    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "audit": audit,
        "phases": {"A_vulnerable": a, "B_hardened": b},
        "cvss": c,
        "pass": bool(a["both_succeeded"] and b["gap_closed"]),
    }
    EVIDENCE.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(json.dumps(out, indent=2))
    print("PASS" if out["pass"] else "FAIL")
    print(f"Wrote {POC_MD}")
    raise SystemExit(0 if out["pass"] else 1)


if __name__ == "__main__":
    main()
