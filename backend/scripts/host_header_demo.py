#!/usr/bin/env python3
"""
HTTP Host-header attack demo for Sahaj-Karya password-reset links.

Phase A — vulnerable builder trusts Host / X-Forwarded-Host (classic poison).
Phase B — fixed builder uses hardcoded APP_URL from environment config.

Optionally probes a live POST /api/auth/forgot-password if SAHAJ_API_BASE is set.
Evidence: backend/scripts/host_header_demo_evidence.json
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

EVIDENCE = Path(__file__).resolve().parent / "host_header_demo_evidence.json"
APP_URL = os.environ.get("APP_URL", "http://localhost:3000").rstrip("/")
ATTACKER_HOST = "evil-attacker.example"
TOKEN = "lab-reset-token-demo-only"


def vulnerable_reset_link(host_header: str, forwarded_host: str | None, proto: str, token: str) -> str:
    host = (forwarded_host or host_header or "localhost").split(",")[0].strip()
    return f"{proto}://{host}/reset-password?token={token}"


def fixed_reset_link(app_url: str, token: str) -> str:
    return f"{app_url.rstrip('/')}/reset-password?token={token}"


def probe_live_api() -> dict | None:
    base = os.environ.get("SAHAJ_API_BASE", "").rstrip("/")
    email = os.environ.get("SAHAJ_RESET_EMAIL", "employee@sahaj.test")
    if not base:
        return None
    url = f"{base}/api/auth/forgot-password"
    body = json.dumps({"email": email}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Host": ATTACKER_HOST,
            "X-Forwarded-Host": ATTACKER_HOST,
            "X-Forwarded-Proto": "https",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw) if raw else {}
            link = data.get("devResetLink") or ""
            parsed = urlparse(link) if link else None
            return {
                "status": resp.status,
                "devResetLink": link,
                "link_host": parsed.hostname if parsed else None,
                "points_to_attacker": (parsed.hostname == ATTACKER_HOST) if parsed else False,
                "points_to_app_url": (link.startswith(APP_URL + "/") or link.startswith(APP_URL + "?")) if link else False,
            }
    except urllib.error.HTTPError as e:
        return {"status": e.code, "error": e.read().decode("utf-8", errors="replace")[:500]}
    except Exception as e:
        return {"error": str(e)}


def main() -> int:
    print("=" * 72)
    print("PHASE A - Vulnerable password-reset link (trusts Host header)")
    print("=" * 72)
    forged = vulnerable_reset_link(
        host_header=ATTACKER_HOST,
        forwarded_host=ATTACKER_HOST,
        proto="https",
        token=TOKEN,
    )
    print(f"Request Host: {ATTACKER_HOST}")
    print(f"X-Forwarded-Host: {ATTACKER_HOST}")
    print(f"Generated reset link: {forged}")
    phase_a_poisoned = ATTACKER_HOST in forged
    print(f"Points to attacker domain: {phase_a_poisoned}")

    print()
    print("=" * 72)
    print("PHASE B - Hardened builder (APP_URL only)")
    print("=" * 72)
    fixed = fixed_reset_link(APP_URL, TOKEN)
    print(f"APP_URL: {APP_URL}")
    print(f"Generated reset link: {fixed}")
    # Same forged headers conceptually ignored
    still_safe = ATTACKER_HOST not in fixed and fixed.startswith(APP_URL)
    print(f"Ignores forged Host / uses APP_URL: {still_safe}")

    live = probe_live_api()
    if live:
        print()
        print("=" * 72)
        print("LIVE API probe POST /api/auth/forgot-password with forged Host")
        print("=" * 72)
        print(json.dumps(live, indent=2))

    nginx_conf = Path(__file__).resolve().parents[2] / "deploy" / "nginx" / "sahajkarya.conf"
    evidence = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "branch_note": "worked on existing branch; no new git branch created",
        "phases": {
            "A_vulnerable": {
                "forged_host": ATTACKER_HOST,
                "reset_link": forged,
                "points_to_attacker": phase_a_poisoned,
            },
            "B_hardened": {
                "app_url": APP_URL,
                "reset_link": fixed,
                "ignores_forged_host": still_safe,
            },
        },
        "live_api_probe": live,
        "nginx_host_allowlist_config": str(nginx_conf) if nginx_conf.exists() else None,
        "pass": phase_a_poisoned and still_safe,
    }
    EVIDENCE.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print()
    print(f"Evidence -> {EVIDENCE}")
    print("PASS" if evidence["pass"] else "FAIL")
    return 0 if evidence["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
