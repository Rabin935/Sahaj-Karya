#!/usr/bin/env python3
"""Generate Password_Reuse_Security_Report.pdf"""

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
OUT = ROOT / "Password_Reuse_Security_Report.pdf"
EV = ROOT / "backend" / "scripts" / "password_reuse_poc_evidence.json"
NE = ROOT / "backend" / "scripts" / "password_reuse_node_retest_evidence.json"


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
    cvss = evidence.get("cvss", {})

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=16, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
    }

    story = []
    story.append(Paragraph("Password Reuse Prevention &amp; Expiry — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 25 July 2026<br/>"
            "CWE-263: history of 5 hashes + 90-day expiry at login",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Resets previously updated only a single passwordHash, so a forced reset after a breach "
            "could be set back to the same compromised password. Hardening adds PasswordHistory "
            "(last 5), passwordChangedAt with a 90-day login gate (requiresPasswordReset, no tokens), "
            f"and PASSWORD_REUSE_BLOCKED audit. Lab pass={evidence.get('pass')}; "
            f"node retest pass={node_ev.get('pass')}.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["Password history", "None", "Last 5 in password_history"],
                ["Reuse on reset", "Accepted (200)", "400 PASSWORD_REUSE_BLOCKED"],
                ["Password age", "Not tracked", "passwordChangedAt + 90 days"],
                ["Expired login", "Issued tokens", "requiresPasswordReset (no tokens)"],
            ],
            [1.6 * inch, 2.2 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. CVSS v3.1", styles["h1"]))
    story.append(
        table(
            [
                ["Phase", "Vector", "Score"],
                [
                    "Before",
                    str(cvss.get("reuse_before_vector", "")),
                    f"{cvss.get('reuse_before_score', '')} ({cvss.get('reuse_before_severity', '')})",
                ],
                [
                    "After",
                    str(cvss.get("reuse_after_vector", "")),
                    f"{cvss.get('reuse_after_score', '')} ({cvss.get('reuse_after_severity', '')})",
                ],
            ],
            [1.0 * inch, 3.8 * inch, 1.4 * inch],
        )
    )

    story.append(Paragraph("3. PoC evidence", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A", "Result"],
                ["Identical password accepted twice", str(a.get("both_succeeded"))],
                ["Note", str(a.get("note", ""))[:80]],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B", "Result"],
                ["Reuse current blocked", str((b.get("reuse_current_hash") or {}).get("code"))],
                ["Reuse previous blocked", str((b.get("reuse_previous_hash") or {}).get("code"))],
                ["Gap closed", str(b.get("gap_closed"))],
                ["Node: reuse current", str(node_ev.get("reuse_of_current_detected"))],
                ["Node: expired old", str(node_ev.get("password_expired_old"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )

    story.append(Paragraph("4. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "cd backend &amp;&amp; npx prisma migrate deploy<br/>"
            "python backend/scripts/password_reuse_poc.py<br/>"
            "cd backend &amp;&amp; npx tsx scripts/password_reuse_node_retest.ts<br/>"
            "See POC_PASSWORD_REUSE_GAP.md and Password_Reuse_Security_Report.md",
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
