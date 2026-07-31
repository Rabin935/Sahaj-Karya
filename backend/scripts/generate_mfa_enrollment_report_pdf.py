#!/usr/bin/env python3
"""Generate MFA_Enrollment_Report.pdf"""

from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "MFA_Enrollment_Report.pdf"
EV = ROOT / "backend" / "scripts" / "mfa_enrollment_poc_evidence.json"
NE = ROOT / "backend" / "scripts" / "mfa_enrollment_node_retest_evidence.json"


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
    a = evidence.get("phases", {}).get("A_vulnerable", {})
    b = evidence.get("phases", {}).get("B_hardened", {})

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=16, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
    }

    story = []
    story.append(Paragraph("MFA Enrollment — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 25 July 2026<br/>"
            "Self-service TOTP: init → QR → confirm OTP → mfaEnabled",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "MFA fields and verify existed, but enrollment did not — step-up fell back to password "
            "whenever mfaEnabled was false. Self-service setup now stores an encrypted pending secret, "
            "enables MFA only after a live OTP confirm, and supports step-up-gated disable. "
            f"Lab pass={evidence.get('pass')}; node retest pass={node_ev.get('pass')}.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["Enrollment", "DB edit only", "/mfa/setup/init + confirm"],
                ["Enable on generate", "N/A", "Forbidden — confirm required"],
                ["Step-up when MFA off", "Password fallback", "Same until enrolled; then OTP"],
                ["Disable", "None", "requireStepUp + MFA_DISABLED audit"],
            ],
            [1.6 * inch, 2.2 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. PoC evidence", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A", "Result"],
                ["Password step-up (MFA off)", str(a.get("gap_demonstrated"))],
                ["Mode", str((a.get("password_step_up") or {}).get("mode"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B", "Result"],
                ["Password rejected after enable", str(b.get("password_rejected_after_enable"))],
                ["OTP accepted after enable", str(b.get("otp_accepted_after_enable"))],
                ["Gap closed", str(b.get("gap_closed"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )

    story.append(Paragraph("3. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "python backend/scripts/mfa_enrollment_poc.py<br/>"
            "cd backend &amp;&amp; npx tsx scripts/mfa_enrollment_node_retest.ts<br/>"
            "npx prisma migrate deploy<br/>"
            "See POC_MFA_ENROLLMENT_GAP.md",
            styles["body"],
        )
    )

    doc = SimpleDocTemplate(
        str(OUT),
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.6 * inch,
    )
    doc.build(story)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
