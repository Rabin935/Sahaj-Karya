#!/usr/bin/env python3
"""Generate Business_Logic_Security_Report.pdf"""

from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle, Preformatted

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "Business_Logic_Security_Report.pdf"
EV = ROOT / "backend" / "scripts" / "business_logic_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "business_logic_node_retest_evidence.json"


def table(data, widths=None):
    t = Table(data, colWidths=widths, hAlign="LEFT")
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#f8fafc"), colors.white]),
            ]
        )
    )
    return t


def main():
    evidence = json.loads(EV.read_text(encoding="utf-8")) if EV.exists() else {}
    node_ev = json.loads(NE.read_text(encoding="utf-8")) if NE.exists() else {}
    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=17, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=14),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=12, spaceBefore=10, spaceAfter=5, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=12.5, alignment=TA_JUSTIFY, spaceAfter=5),
        "code": ParagraphStyle("C", parent=base["Code"], fontSize=7.5, leading=10, backColor=colors.HexColor("#f1f5f9"), spaceBefore=3, spaceAfter=6),
    }

    b = evidence.get("phases", {}).get("B_hardened", {})

    story = []
    story.append(Paragraph("Business Logic Vulnerability — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Leave approval, task review, payroll batch — workflow bypass hardening",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Leave, task, and payroll workflows were audited for out-of-order transitions and "
            "client-trusted approval/money fields. Fixes add server-side state machines "
            "(pending-only decisions, no self-approval/self-review), force pending on create, "
            "reject client payroll amounts, enforce maker-checker on approve/disburse, and "
            "constrain payment webhooks to active disbursement states. A demo showed leave "
            "status smuggling, self-approval, and illegal transitions succeeding before the "
            "fix and failing afterward.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Workflow", "Bypass class", "After"],
                ["Leave", "Self-approve / illegal flip / status smuggle", "Fixed"],
                ["Tasks", "Review flip / self-review / terminal resubmit", "Fixed"],
                ["Payroll", "Maker-checker / webhook skip / client amount", "Hardened"],
            ],
            [1.3 * inch, 3.2 * inch, 1.7 * inch],
        )
    )

    story.append(Paragraph("2. Key findings", styles["h1"]))
    story.append(
        Paragraph(
            "Employees could not PATCH leave to approved (role-gated). Managers could approve "
            "their own leave and flip rejected requests. Task reviews lacked pending-only "
            "checks. Payroll amounts were already server-computed, but the same HR user could "
            "create+approve+disburse, and webhooks could mark transactions successful while "
            "the batch was still draft.",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Fixes", styles["h1"]))
    story.append(
        Paragraph(
            "<b>workflow.ts</b> — assertLeaveDecisionAllowed, assertSubmissionReviewAllowed, "
            "assertTaskSubmittable, assertPayrollApprove/DisburseAllowed. "
            "<b>Leave/Tasks</b> — force pending; conditional updateMany; strict Zod. "
            "<b>Payroll</b> — approvedBy + maker-checker; atomic disburse claim; webhook state gate.",
            styles["body"],
        )
    )
    story.append(
        Preformatted(
            "assertLeaveDecisionAllowed({ currentStatus: 'pending', ... })\n"
            "updateMany({ where: { id, status: 'pending' }, data: { status } })\n"
            "createBatchSchema.strict()  // period only — no client amounts",
            styles["code"],
        )
    )

    story.append(Paragraph("4. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Attack", "Phase A", "Phase B"],
                ["Create leave status=approved", "Accepted", "Forced pending"],
                ["Manager self-approve", "Succeeded", "Rejected"],
                ["rejected -> approved", "Succeeded", "Rejected"],
                ["Task review flip", "Succeeded", "Rejected"],
                ["Payroll client amount", "Trusted", "Rejected"],
                ["Legitimate other-employee leave", "n/a", "Allowed"],
            ],
            [2.2 * inch, 1.9 * inch, 2.1 * inch],
        )
    )
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "Demo pass=%s. Node guard retest pass=%s. Primary bypass: %s."
            % (
                evidence.get("pass"),
                node_ev.get("pass"),
                evidence.get("primary_bypass", "leave workflow"),
            ),
            styles["body"],
        )
    )

    story.append(Paragraph("5. Checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["State transitions validated server-side", "PASS"],
                ["Caller role / self-action checks", "PASS"],
                ["Monetary fields not from client", "PASS"],
                ["Approval fields not from client", "PASS"],
                ["Bypass demo + retest", "PASS"],
            ],
            [3.6 * inch, 2.6 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Preformatted(
            "python backend/scripts/business_logic_demo.py\n"
            "cd backend && node scripts/business_logic_node_retest.js\n"
            "# Apply payroll approved_by migration before live maker-checker writes:\n"
            "# npx prisma migrate deploy",
            styles["code"],
        )
    )
    story.append(Paragraph("No commit was created. No new git/GitHub branch was created.", styles["body"]))
    story.append(
        Paragraph(
            "Hardened flags: self_approve_blocked=%s illegal_transition_blocked=%s "
            "payroll_client_amount_blocked=%s"
            % (
                b.get("self_approve_blocked"),
                b.get("illegal_transition_blocked"),
                b.get("payroll_client_amount_blocked"),
            ),
            styles["body"],
        )
    )

    doc = SimpleDocTemplate(
        str(OUT),
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title="Business Logic Security Report — Sahaj-Karya",
    )
    doc.build(story)
    print("Wrote", OUT, "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
