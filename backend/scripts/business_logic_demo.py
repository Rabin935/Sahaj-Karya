#!/usr/bin/env python3
"""
Business-logic workflow bypass demo for Sahaj-Karya.

Primary scenario (leave approval):
  Phase A — vulnerable decideLeave: no pending-only check, no self-approval block;
            also accepts status smuggled on create.
  Phase B — hardened rules from backend/src/lib/workflow.ts.

Also covers task review flip and payroll maker-checker / client amount rejection.
Evidence: backend/scripts/business_logic_demo_evidence.json
"""
from __future__ import annotations

import json
import time
from pathlib import Path

EVIDENCE = Path(__file__).resolve().parent / "business_logic_demo_evidence.json"


# --- Vulnerable (pre-fix) simulations ---

def vuln_create_leave(actor_employee_id: str, body: dict) -> dict:
    # Trusts client status if present — classic parameter manipulation.
    status = body.get("status", "pending")
    return {
        "id": "leave-1",
        "employeeId": actor_employee_id,
        "status": status,
        "accepted_client_status": "status" in body,
    }


def vuln_decide_leave(leave: dict, actor_employee_id: str, next_status: str) -> dict:
    # No pending check, no self-approval check.
    leave = {**leave, "status": next_status, "approvedBy": actor_employee_id}
    return {"ok": True, "leave": leave}


def vuln_review_submission(submission: dict, next_status: str) -> dict:
    # Allows rejected/changes_requested → approved without new submission.
    return {"ok": True, "submission": {**submission, "reviewStatus": next_status}}


def vuln_create_batch(body: dict) -> dict:
    # Trusts client amount if provided.
    amount = body.get("amount", 50000)
    return {"ok": True, "amount": amount, "trusted_client_amount": "amount" in body}


# --- Hardened (post-fix) simulations mirroring workflow.ts ---

def hard_create_leave(actor_employee_id: str, body: dict) -> dict:
    # status / approvedBy from client are ignored; always pending.
    return {
        "id": "leave-1",
        "employeeId": actor_employee_id,
        "status": "pending",
        "ignored_client_status": body.get("status"),
    }


def hard_decide_leave(leave: dict, actor_employee_id: str, next_status: str) -> dict:
    if leave["status"] != "pending":
        return {"ok": False, "error": f'cannot decide from status "{leave["status"]}"'}
    if leave["employeeId"] == actor_employee_id:
        return {"ok": False, "error": "cannot approve or reject your own leave request"}
    if next_status not in ("approved", "rejected"):
        return {"ok": False, "error": "invalid decision"}
    return {"ok": True, "leave": {**leave, "status": next_status}}


def hard_review_submission(submission: dict, task_status: str, reviewer_employee_id: str, next_status: str) -> dict:
    if submission["reviewStatus"] != "pending":
        return {"ok": False, "error": f'cannot review from "{submission["reviewStatus"]}"'}
    if task_status not in ("submitted", "in_progress"):
        return {"ok": False, "error": f'task not awaiting review ("{task_status}")'}
    if submission["submittedBy"] == reviewer_employee_id:
        return {"ok": False, "error": "cannot review your own task submission"}
    return {"ok": True, "submission": {**submission, "reviewStatus": next_status}}


def hard_create_batch(body: dict) -> dict:
    # period only — amount always server-computed.
    if "amount" in body or "status" in body or "transactions" in body:
        return {"ok": False, "error": "strict schema rejects client amount/status/line items"}
    return {"ok": True, "amount": 42150.0, "server_computed": True}


def main() -> int:
    print("=" * 72)
    print("PHASE A - Vulnerable leave workflow bypass")
    print("=" * 72)

    manager_emp = "emp-manager-1"
    # 1) Employee/manager smuggles status=approved on create
    created = vuln_create_leave(manager_emp, {"type": "annual", "status": "approved"})
    print(f"[A1] Create with status=approved -> status={created['status']} smuggled={created['accepted_client_status']}")

    # 2) Manager self-approves pending leave
    pending = {"id": "leave-2", "employeeId": manager_emp, "status": "pending"}
    self_approved = vuln_decide_leave(pending, manager_emp, "approved")
    print(f"[A2] Self-approve pending leave -> ok={self_approved['ok']} status={self_approved['leave']['status']}")

    # 3) Flip rejected -> approved (illegal transition)
    rejected = {"id": "leave-3", "employeeId": "emp-other", "status": "rejected"}
    flipped = vuln_decide_leave(rejected, manager_emp, "approved")
    print(f"[A3] rejected->approved flip -> ok={flipped['ok']} status={flipped['leave']['status']}")

    # 4) Task: approve previously rejected submission without resubmit
    sub = {"id": "sub-1", "submittedBy": "emp-1", "reviewStatus": "rejected"}
    task_flip = vuln_review_submission(sub, "approved")
    print(f"[A4] Task rejected->approved without resubmit -> ok={task_flip['ok']}")

    # 5) Payroll: client-supplied amount accepted
    batch = vuln_create_batch({"period": "2026-07", "amount": 999999})
    print(f"[A5] Payroll client amount 999999 -> accepted={batch['trusted_client_amount']} amount={batch['amount']}")

    phase_a = {
        "status_smuggle_on_create": created,
        "self_approve": self_approved,
        "illegal_transition": flipped,
        "task_review_flip": task_flip,
        "payroll_client_amount": batch,
        "bypasses_succeeded": True,
    }

    print()
    print("=" * 72)
    print("PHASE B - Hardened workflow guards")
    print("=" * 72)

    created_b = hard_create_leave(manager_emp, {"type": "annual", "status": "approved"})
    print(f"[B1] Create with status=approved -> forced status={created_b['status']} (ignored={created_b['ignored_client_status']})")

    self_b = hard_decide_leave({"id": "leave-2", "employeeId": manager_emp, "status": "pending"}, manager_emp, "approved")
    print(f"[B2] Self-approve -> ok={self_b['ok']} error={self_b.get('error')}")

    flip_b = hard_decide_leave({"id": "leave-3", "employeeId": "emp-other", "status": "rejected"}, manager_emp, "approved")
    print(f"[B3] rejected->approved -> ok={flip_b['ok']} error={flip_b.get('error')}")

    # Legitimate path still works
    legit = hard_decide_leave({"id": "leave-4", "employeeId": "emp-other", "status": "pending"}, manager_emp, "approved")
    print(f"[B4] Legitimate manager decision on other employee -> ok={legit['ok']}")

    task_b = hard_review_submission(
        {"id": "sub-1", "submittedBy": "emp-1", "reviewStatus": "rejected"},
        "rejected",
        "emp-manager-1",
        "approved",
    )
    print(f"[B5] Task rejected->approved -> ok={task_b['ok']} error={task_b.get('error')}")

    payroll_b = hard_create_batch({"period": "2026-07", "amount": 999999})
    print(f"[B6] Payroll client amount -> ok={payroll_b['ok']} error={payroll_b.get('error')}")

    payroll_ok = hard_create_batch({"period": "2026-07"})
    print(f"[B7] Payroll period-only -> ok={payroll_ok['ok']} server_amount={payroll_ok.get('amount')}")

    phase_b = {
        "status_smuggle_blocked": created_b["status"] == "pending",
        "self_approve_blocked": not self_b["ok"],
        "illegal_transition_blocked": not flip_b["ok"],
        "legitimate_decision_allowed": legit["ok"],
        "task_flip_blocked": not task_b["ok"],
        "payroll_client_amount_blocked": not payroll_b["ok"],
        "payroll_server_compute_ok": payroll_ok["ok"],
    }
    phase_b["all_bypasses_blocked"] = all(
        [
            phase_b["status_smuggle_blocked"],
            phase_b["self_approve_blocked"],
            phase_b["illegal_transition_blocked"],
            phase_b["task_flip_blocked"],
            phase_b["payroll_client_amount_blocked"],
            phase_b["legitimate_decision_allowed"],
            phase_b["payroll_server_compute_ok"],
        ]
    )

    evidence = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "branch_note": "worked on existing branch; no new git branch created",
        "primary_bypass": "leave self-approval + illegal status transition + status smuggling on create",
        "phases": {"A_vulnerable": phase_a, "B_hardened": phase_b},
        "pass": phase_a["bypasses_succeeded"] and phase_b["all_bypasses_blocked"],
    }
    EVIDENCE.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print()
    print(f"Evidence -> {EVIDENCE}")
    print("PASS" if evidence["pass"] else "FAIL")
    return 0 if evidence["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
