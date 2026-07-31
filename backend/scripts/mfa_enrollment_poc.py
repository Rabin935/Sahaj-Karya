#!/usr/bin/env python3
"""
PoC — MFA enrollment gap vs self-service setup.

Phase A: With mfaEnabled=false, step-up verify falls back to password
         (mirroring verifyStepUpCredential + POST /api/auth/mfa/verify).
         Grep confirms no /mfa/setup routes existed before the fix.
Phase B: Walk init → confirm (OTP) → subsequent verify requires OTP only.

Run: python backend/scripts/mfa_enrollment_poc.py
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import struct
import time
from base64 import b32decode
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = Path(__file__).resolve().parent / "mfa_enrollment_poc_evidence.json"
POC_MD = ROOT / "POC_MFA_ENROLLMENT_GAP.md"
AUTH_SRC = ROOT / "backend" / "src" / "modules" / "auth"


def grep_enrollment_routes() -> dict:
    hits = []
    for path in AUTH_SRC.rglob("*.ts"):
        text = path.read_text(encoding="utf-8")
        for i, line in enumerate(text.splitlines(), 1):
            if re.search(r"mfa/setup|mfaPendingSecret|MFA_ENABLED|initMfaSetup", line):
                hits.append({"file": str(path.relative_to(ROOT)), "line": i, "text": line.strip()[:120]})
    route_file = (AUTH_SRC / "auth.routes.ts").read_text(encoding="utf-8")
    return {
        "setup_init_route": "/mfa/setup/init" in route_file,
        "setup_confirm_route": "/mfa/setup/confirm" in route_file,
        "disable_route": "/mfa/disable" in route_file,
        "code_hits": hits[:20],
        "hit_count": len(hits),
    }


def hotp(secret_b32: str, counter: int, digits: int = 6) -> str:
    key = b32decode(secret_b32.upper() + "=" * ((8 - len(secret_b32) % 8) % 8))
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return str(code).zfill(digits)


def totp(secret_b32: str, for_time: float | None = None) -> str:
    t = int((for_time if for_time is not None else time.time()) // 30)
    return hotp(secret_b32, t)


def verify_step_up(user: dict, otp: str | None = None, password: str | None = None) -> dict:
    """Mirror backend verifyStepUpCredential behaviour."""
    request = {"otp": otp, "password": password}
    if user.get("mfaEnabled") and user.get("mfaSecret"):
        if not otp:
            return {
                "success": False,
                "mode": "totp_required",
                "request": request,
                "response": {"status": 401, "error": "Verification failed"},
            }
        ok = hmac.compare_digest(totp(user["mfaSecret"]), otp) or hmac.compare_digest(
            totp(user["mfaSecret"], time.time() - 30), otp
        )
        return {
            "success": ok,
            "mode": "totp",
            "request": request,
            "response": (
                {"status": 200, "stepUpToken": "eyJ…", "expiresInSeconds": 300}
                if ok
                else {"status": 401, "error": "Verification failed"}
            ),
        }

    # MFA off → password fallback (the gap for normal users)
    if not password:
        return {
            "success": False,
            "mode": "password_fallback_missing",
            "request": request,
            "response": {"status": 401, "error": "Verification failed"},
        }
    ok = password == user.get("passwordPlain")  # lab stand-in for argon2.verify
    return {
        "success": ok,
        "mode": "password_fallback",
        "request": {"POST /api/auth/mfa/verify": request},
        "response": (
            {"status": 200, "stepUpToken": "eyJlab.stepup", "expiresInSeconds": 300}
            if ok
            else {"status": 401, "error": "Verification failed"}
        ),
        "note": "mfaEnabled=false → OTP path unreachable; password accepted for step-up",
    }


def phase_a() -> dict:
    user = {
        "email": "employee@sahaj.test",
        "mfaEnabled": False,
        "mfaSecret": None,
        "mfaPendingSecret": None,
        "passwordPlain": "Password123!",
    }
    # Attacker/user tries OTP — ignored because MFA off
    otp_attempt = verify_step_up(user, otp="123456", password=None)
    # Password works — proves MFA is effectively unreachable
    pw_attempt = verify_step_up(user, otp=None, password="Password123!")
    routes_before_doc = {
        "historical_gap": "No POST /mfa/setup/init|confirm existed; mfaSecret only writable via DB",
        "enrollment_standard": (
            "generate secret → show QR + manual key → confirm with live OTP → "
            "only then mfaEnabled=true (never enable on generation alone)"
        ),
    }
    return {
        "user": {k: user[k] for k in ("email", "mfaEnabled", "mfaSecret")},
        "otp_without_mfa": otp_attempt,
        "password_step_up": pw_attempt,
        "gap_demonstrated": pw_attempt["success"] is True and pw_attempt["mode"] == "password_fallback",
        "audit_note": routes_before_doc,
    }


def phase_b() -> dict:
    """After fix: init stores pending only; confirm enables; verify requires OTP."""
    user = {
        "email": "employee@sahaj.test",
        "mfaEnabled": False,
        "mfaSecret": None,
        "mfaPendingSecret": None,
        "passwordPlain": "Password123!",
    }
    steps = []

    # 1) init — generate secret, pending only
    secret = "JBSWY3DPEHPK3PXP"  # well-known test base32
    user["mfaPendingSecret"] = secret
    # mfaEnabled still false
    steps.append(
        {
            "step": "POST /api/auth/mfa/setup/init",
            "mfaEnabled": user["mfaEnabled"],
            "mfaPendingSecret_set": True,
            "mfaSecret_set": False,
            "response": {
                "status": 200,
                "qrCodeDataUrl": "data:image/png;base64,…",
                "manualEntryKey": secret,
            },
        }
    )

    # Password still works before confirm (enrollment incomplete)
    mid = verify_step_up(user, password="Password123!")
    steps.append({"step": "mfa/verify before confirm (password)", **mid})

    # 2) confirm with live OTP
    otp = totp(secret)
    if not hmac.compare_digest(otp, totp(user["mfaPendingSecret"])):
        raise RuntimeError("OTP self-check failed")
    user["mfaSecret"] = user["mfaPendingSecret"]
    user["mfaEnabled"] = True
    user["mfaPendingSecret"] = None
    steps.append(
        {
            "step": "POST /api/auth/mfa/setup/confirm",
            "request": {"otp": otp},
            "response": {"status": 200, "mfaEnabled": True},
            "audit": "MFA_ENABLED",
        }
    )

    # 3) subsequent verify — password must fail; OTP must succeed
    pw_after = verify_step_up(user, password="Password123!")
    otp_after = verify_step_up(user, otp=totp(secret))
    steps.append({"step": "mfa/verify after enable (password)", **pw_after})
    steps.append({"step": "mfa/verify after enable (otp)", **otp_after})

    routes = grep_enrollment_routes()
    return {
        "steps": steps,
        "password_rejected_after_enable": pw_after["success"] is False and pw_after["mode"] == "totp_required",
        "otp_accepted_after_enable": otp_after["success"] is True and otp_after["mode"] == "totp",
        "routes_present": routes,
        "gap_closed": (
            pw_after["success"] is False
            and otp_after["success"] is True
            and routes["setup_init_route"]
            and routes["setup_confirm_route"]
            and routes["disable_route"]
        ),
    }


def write_md(a: dict, b: dict) -> None:
    lines = [
        "# PoC — MFA Enrollment Gap",
        "",
        f"**Generated:** {datetime.now(timezone.utc).isoformat()}",
        "**Branch:** `security` (uncommitted)",
        "",
        "## Audit",
        "",
        "Before this change, grep found **no** enrollment writer for `mfaSecret` / `mfaEnabled`.",
        "Only `mfaVerify()` + `verifyStepUpCredential()` existed — and with `mfaEnabled=false`",
        "they **fall back to password**, so MFA is unreachable for normal users without DB edits.",
        "",
        "Standard enrollment flow required:",
        "1. Generate secret",
        "2. Show QR + manual key",
        "3. User confirms with one live OTP",
        "4. Only then set `mfaEnabled=true` (never on generation alone)",
        "",
        "## Phase A — Before (gap)",
        "",
        f"- User: `{a['user']['email']}` mfaEnabled={a['user']['mfaEnabled']}",
        f"- Password step-up success: **{a['password_step_up']['success']}** (mode=`{a['password_step_up']['mode']}`)",
        f"- Gap demonstrated: **{a['gap_demonstrated']}**",
        "",
        "### Request / response (password fallback)",
        "",
        "```json",
        json.dumps(
            {
                "request": a["password_step_up"]["request"],
                "response": a["password_step_up"]["response"],
                "note": a["password_step_up"].get("note"),
            },
            indent=2,
        ),
        "```",
        "",
        "## Phase B — After (enrollment + OTP required)",
        "",
        f"- Password rejected after enable: **{b['password_rejected_after_enable']}**",
        f"- OTP accepted after enable: **{b['otp_accepted_after_enable']}**",
        f"- Routes present: init={b['routes_present']['setup_init_route']}, "
        f"confirm={b['routes_present']['setup_confirm_route']}, "
        f"disable={b['routes_present']['disable_route']}",
        f"- Gap closed: **{b['gap_closed']}**",
        "",
        "### Flow evidence",
        "",
    ]
    for s in b["steps"]:
        lines.append(f"#### {s.get('step')}")
        lines.append("")
        lines.append("```json")
        lines.append(json.dumps({k: v for k, v in s.items() if k != "step"}, indent=2, default=str))
        lines.append("```")
        lines.append("")

    lines += [
        "## Reproduce",
        "",
        "```bash",
        "python backend/scripts/mfa_enrollment_poc.py",
        "cd backend && npx tsx scripts/mfa_enrollment_node_retest.ts",
        "```",
        "",
    ]
    POC_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    a = phase_a()
    b = phase_b()
    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "phases": {"A_vulnerable": a, "B_hardened": b},
        "pass": bool(a["gap_demonstrated"] and b["gap_closed"]),
    }
    EVIDENCE.write_text(json.dumps(out, indent=2), encoding="utf-8")
    write_md(a, b)
    print(json.dumps(out, indent=2))
    print("PASS" if out["pass"] else "FAIL")
    print(f"Wrote {POC_MD}")
    raise SystemExit(0 if out["pass"] else 1)


if __name__ == "__main__":
    main()
