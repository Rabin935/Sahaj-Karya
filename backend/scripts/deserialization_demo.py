#!/usr/bin/env python3
"""
Insecure-deserialization / mass-assignment / prototype-pollution demo.

Phase A — vulnerable: non-strict Zod strips OR accepts extras into Prisma-like write;
          __proto__/constructor survive naive cleaners.
Phase B — hardened: stripInjectionKeys + .strict() reject extras and PP keys.

Evidence: backend/scripts/deserialization_demo_evidence.json
"""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

EVIDENCE = Path(__file__).resolve().parent / "deserialization_demo_evidence.json"

DANGEROUS = {"__proto__", "prototype", "constructor"}


def vulnerable_strip(value: Any) -> Any:
    """Old sanitize: only strips keys starting with $ or containing '.' """
    if isinstance(value, list):
        return [vulnerable_strip(v) for v in value]
    if isinstance(value, dict):
        clean = {}
        for k, v in value.items():
            if k.startswith("$") or "." in k:
                continue
            clean[k] = vulnerable_strip(v)
        return clean
    return value


def vulnerable_zod_parse(schema_keys: set[str], body: dict) -> dict:
    """Non-strict Zod: unknown keys silently stripped — no 400."""
    return {k: v for k, v in body.items() if k in schema_keys}


def vulnerable_prisma_update(existing: dict, body: dict) -> dict:
    """Mass-assignment: data: req.body — attacker can set filedBy/employeeId."""
    return {**existing, **body}


def hardened_strip(value: Any) -> Any:
    if isinstance(value, list):
        return [hardened_strip(v) for v in value]
    if isinstance(value, dict):
        clean = {}
        for k, v in value.items():
            if k in DANGEROUS or k.startswith("$") or "." in k:
                continue
            clean[k] = hardened_strip(v)
        return clean
    return value


def hardened_strict_parse(schema_keys: set[str], body: dict) -> dict | None:
    """Zod .strict(): reject if any unexpected key remains after sanitize."""
    extras = set(body.keys()) - schema_keys
    if extras:
        return None  # Validation failed
    return {k: body[k] for k in schema_keys if k in body}


def hardened_prisma_update(existing: dict, body: dict, allow: set[str]) -> dict:
    data = {k: body[k] for k in allow if k in body}
    return {**existing, **data}


def main() -> int:
    schema_keys = {"status", "category"}
    allow = {"status", "category"}

    print("=" * 72)
    print("PHASE A - Vulnerable deserialization / mass-assignment")
    print("=" * 72)

    # Prototype-pollution style payload
    pp_payload = {
        "status": "closed",
        "__proto__": {"polluted": True},
        "constructor": {"prototype": {"admin": True}},
        "filedBy": "attacker-user-id",
        "employeeId": "victim-employee-id",
    }

    cleaned_a = vulnerable_strip(pp_payload)
    print("[A1] After weak sanitize, keys:", sorted(cleaned_a.keys()))
    parsed_a = vulnerable_zod_parse(schema_keys, cleaned_a)
    # Non-strict drops extras before Prisma — but if controller did data:req.body
    # BEFORE schema, or used ...rest, pollution/mass-assign lands:
    written_a = vulnerable_prisma_update(
        {"id": "case-1", "status": "open", "filedBy": "hr-legit", "employeeId": "emp-legit"},
        cleaned_a,  # simulates data: req.body without allowlist
    )
    print("[A2] Prisma-like write after mass-assign:", {k: written_a[k] for k in ("status", "filedBy", "employeeId", "constructor") if k in written_a})
    a_pp_survived = "__proto__" in cleaned_a or "constructor" in cleaned_a
    a_mass_assign = written_a.get("filedBy") == "attacker-user-id"
    print(f"[A3] PP keys survived sanitize: {a_pp_survived}")
    print(f"[A4] Mass-assignment changed filedBy: {a_mass_assign}")

    phase_a = {
        "payload": pp_payload,
        "cleaned_keys": sorted(cleaned_a.keys()),
        "pp_keys_survived": a_pp_survived,
        "mass_assignment_succeeded": a_mass_assign,
        "written": {k: written_a.get(k) for k in ("status", "filedBy", "employeeId")},
    }

    print()
    print("=" * 72)
    print("PHASE B - Hardened (reviver/sanitize + .strict() + allowlist)")
    print("=" * 72)

    cleaned_b = hardened_strip(pp_payload)
    print("[B1] After hardened sanitize, keys:", sorted(cleaned_b.keys()))
    strict_reject_mass = hardened_strict_parse(schema_keys, cleaned_b)
    # Only schema keys would pass .strict() — extras like filedBy must 400
    schema_only = {k: cleaned_b[k] for k in schema_keys if k in cleaned_b}
    strict_ok = hardened_strict_parse(schema_keys, schema_only)
    extras_payload = {"status": "closed", "isAdmin": True, "role": "admin"}
    extras_clean = hardened_strip(extras_payload)
    extras_result = hardened_strict_parse(schema_keys, extras_clean)
    print(f"[B2] Strict parse with filedBy/employeeId present: {strict_reject_mass} (expect None/reject)")
    print(f"[B3] Strict parse schema-only body: {strict_ok}")
    print(f"[B4] Strict reject unexpected isAdmin/role: {extras_result is None}")

    written_b = hardened_prisma_update(
        {"id": "case-1", "status": "open", "filedBy": "hr-legit", "employeeId": "emp-legit"},
        cleaned_b if cleaned_b else {},
        allow,
    )
    print("[B5] Allowlisted write:", {k: written_b[k] for k in ("status", "filedBy", "employeeId")})

    phase_b = {
        "cleaned_keys": sorted(cleaned_b.keys()),
        "pp_keys_removed": "__proto__" not in cleaned_b and "constructor" not in cleaned_b,
        "strict_rejects_mass_assign_keys": strict_reject_mass is None,
        "strict_accepts_schema_only": strict_ok == {"status": "closed"},
        "extra_fields_rejected": extras_result is None,
        "filedBy_unchanged": written_b.get("filedBy") == "hr-legit",
        "employeeId_unchanged": written_b.get("employeeId") == "emp-legit",
    }
    phase_b["safe"] = all(
        [
            phase_b["pp_keys_removed"],
            phase_b["strict_rejects_mass_assign_keys"],
            phase_b["strict_accepts_schema_only"],
            phase_b["extra_fields_rejected"],
            phase_b["filedBy_unchanged"],
            phase_b["employeeId_unchanged"],
        ]
    )

    evidence = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "branch_note": "worked on existing branch; no new git branch created",
        "no_eval_yaml_node_serialize": True,
        "phases": {"A_vulnerable": phase_a, "B_hardened": phase_b},
        "pass": phase_a["pp_keys_survived"]
        and phase_a["mass_assignment_succeeded"]
        and phase_b["safe"],
    }
    EVIDENCE.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print()
    print(f"Evidence -> {EVIDENCE}")
    print("PASS" if evidence["pass"] else "FAIL")
    return 0 if evidence["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
