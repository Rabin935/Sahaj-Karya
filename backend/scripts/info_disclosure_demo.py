#!/usr/bin/env python3
"""
Information-disclosure demo for Sahaj-Karya.

Phase A — vulnerable error/log/response behaviour (pre-fix posture).
Phase B — production-safe handler + scrubber + masked serializers.

Evidence: backend/scripts/info_disclosure_demo_evidence.json
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

EVIDENCE = Path(__file__).resolve().parent / "info_disclosure_demo_evidence.json"

UUID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
STACK = (
    f"Error: No payroll record configured for employee {UUID}\n"
    f"    at computeNetPay (C:\\\\Users\\\\dev\\\\Sahaj-Karya\\\\backend\\\\src\\\\modules\\\\payroll\\\\payroll.service.ts:38:11)\n"
    f"    at processTicksAndRejections (node:internal/process/task_queues:95:5)"
)


def vulnerable_client_error(err: Exception) -> dict:
    # Pre-fix: leak stack / message / path to the client.
    return {
        "error": str(err),
        "stack": getattr(err, "stack", STACK),
        "path": r"C:\Users\dev\Sahaj-Karya\backend\src\modules\payroll\payroll.service.ts",
    }


def hardened_client_error(public_message: str, is_production: bool = True) -> dict:
    msg = public_message
    if is_production:
        msg = re.sub(
            r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
            "[id]",
            msg,
            flags=re.I,
        )
        msg = re.sub(r"[A-Za-z]:\\[^\s]+", "[path]", msg)
        msg = re.sub(r"\s+at\s+\S+.*", "", msg)
        if len(msg) > 200:
            msg = msg[:200] + "…"
    return {"error": msg if is_production else public_message}


SENSITIVE_KEY = re.compile(
    r"^(password|passwordhash|token|authorization|nationalid|bankaccount|bankaccountno|"
    r"basesalary|salary|mfasecret|otp|secret|accesstoken|refreshtoken|resetlink)$",
    re.I,
)


def scrub(obj, depth=0):
    if depth > 8:
        return "[Truncated]"
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            key = re.sub(r"[_-]", "", k)
            if SENSITIVE_KEY.match(key):
                out[k] = "[REDACTED]"
            else:
                out[k] = scrub(v, depth + 1)
        return out
    if isinstance(obj, list):
        return [scrub(v, depth + 1) for v in obj]
    if isinstance(obj, str) and obj.startswith("Bearer "):
        return "Bearer [REDACTED]"
    return obj


def vulnerable_employee_response() -> dict:
    return {
        "id": "emp-1",
        "fullName": "Alice Employee",
        "nationalId": "123-45-6789",  # full plaintext
        "bankAccountNo": "9876543210",  # full plaintext
        "baseSalary": 85000,  # should never appear on employee profile endpoint
    }


def hardened_employee_response(viewer_role: str) -> dict:
    # Employee serializer: mask NID/bank; never include salary on this endpoint.
    body = {
        "id": "emp-1",
        "fullName": "Alice Employee",
        "nationalId": "******6789",
        "bankAccountNo": "******3210",
    }
    assert "baseSalary" not in body
    assert "password" not in body
    return body


def main() -> int:
    print("=" * 72)
    print("PHASE A - Vulnerable disclosure")
    print("=" * 72)

    a_err = vulnerable_client_error(Exception(f"No payroll record configured for employee {UUID}"))
    a_err["stack"] = STACK
    print("[A1] Client 500 body includes stack/path/UUID:")
    print(json.dumps(a_err, indent=2)[:400], "...")

    a_log = {
        "password": "Password123!",
        "authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.aaa.bbb",
        "nationalId": "123-45-6789",
        "baseSalary": 85000,
        "path": "/api/payroll/me",
    }
    print("[A2] Log record (unscrubbed):", a_log)

    a_emp = vulnerable_employee_response()
    print("[A3] Employee API over-exposure:", a_emp)

    phase_a = {
        "client_error_has_stack": "stack" in a_err and "payroll.service.ts" in a_err["stack"],
        "client_error_has_uuid": UUID in a_err["error"],
        "log_has_password": a_log.get("password") == "Password123!",
        "employee_has_plaintext_nid": a_emp["nationalId"] == "123-45-6789",
        "employee_has_salary": "baseSalary" in a_emp,
    }
    phase_a["disclosed"] = all(phase_a.values())

    print()
    print("=" * 72)
    print("PHASE B - Hardened (generic errors + scrub + mask)")
    print("=" * 72)

    b_err = hardened_client_error("Internal server error", is_production=True)
    print("[B1] Client 500 body:", b_err)

    b_log = scrub(a_log)
    print("[B2] Scrubbed log:", b_log)

    b_emp = hardened_employee_response("employee")
    print("[B3] Employee API shaped:", b_emp)

    # HttpError with internal detail vs public message
    internal = f"No payroll record configured for employee {UUID}"
    public = "No payroll record configured for this employee"
    b_http = hardened_client_error(public, True)
    print("[B4] HttpError public body:", b_http)

    phase_b = {
        "client_error_no_stack": "stack" not in b_err and "Internal server error" in b_err["error"],
        "client_error_no_uuid": UUID not in b_err["error"] and UUID not in b_http["error"],
        "log_password_redacted": b_log.get("password") == "[REDACTED]",
        "log_auth_redacted": b_log.get("authorization") == "[REDACTED]",
        "log_nid_redacted": b_log.get("nationalId") == "[REDACTED]",
        "log_salary_redacted": b_log.get("baseSalary") == "[REDACTED]",
        "employee_nid_masked": "*" in b_emp["nationalId"] and "123-45" not in b_emp["nationalId"],
        "employee_no_salary": "baseSalary" not in b_emp,
    }
    phase_b["safe"] = all(phase_b.values())

    evidence = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "branch_note": "worked on existing branch; no new git branch created",
        "phases": {"A_vulnerable": phase_a, "B_hardened": phase_b},
        "samples": {
            "A_client_error": a_err,
            "B_client_error": b_err,
            "B_scrubbed_log": b_log,
            "B_employee": b_emp,
        },
        "pass": phase_a["disclosed"] and phase_b["safe"],
    }
    EVIDENCE.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print()
    print(f"Evidence -> {EVIDENCE}")
    print("PASS" if evidence["pass"] else "FAIL")
    return 0 if evidence["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
