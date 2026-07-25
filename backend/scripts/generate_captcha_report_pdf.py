#!/usr/bin/env python3
"""Generate CAPTCHA_Credential_Stuffing_Report.pdf"""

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
OUT = ROOT / "CAPTCHA_Credential_Stuffing_Report.pdf"
EV = ROOT / "backend" / "scripts" / "captcha_gap_poc_evidence.json"
NE = ROOT / "backend" / "scripts" / "captcha_node_retest_evidence.json"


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
    story.append(Paragraph("CAPTCHA / Credential Stuffing — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 25 July 2026<br/>"
            "Cloudflare Turnstile on login after repeated failures (CWE-307)",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Rate limits and lockout alone did not stop distributed credential stuffing. "
            "A 15-attempt PoC across distinct IPs/accounts never tripped a bucket. "
            "Turnstile is now required when failedLoginCount ≥ 3. "
            f"Lab pass={evidence.get('pass')}; node retest pass={node_ev.get('pass')}. "
            f"CVSS before {cvss.get('before_score')} ({cvss.get('before_severity')}) → "
            f"after {cvss.get('after_score')} ({cvss.get('after_severity')}).",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["CAPTCHA", "Absent", "Turnstile after 3 failures"],
                ["Distributed stuffing", "Password check reached", "Blocked at CAPTCHA gate"],
                ["Audit", "LOGIN_FAILURE only", "+ CAPTCHA_FAILURE"],
            ],
            [1.6 * inch, 2.2 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. PoC evidence", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A (gap)", "Value"],
                ["Attempts", str(a.get("attempts"))],
                ["Reached password check", str(a.get("reached_password_check"))],
                ["Max IP / account bucket", f"{a.get('max_ip_bucket')} / {a.get('max_account_bucket')}"],
                ["Gap demonstrated", str(a.get("gap_demonstrated"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B (retest)", "Value"],
                ["Captcha blocks", str(b.get("captcha_blocks"))],
                ["Rate-limit blocks", str(b.get("blocked_rate_limit"))],
                ["Gap closed", str(b.get("gap_closed"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )

    story.append(Paragraph("3. CVSS v3.1 (CWE-307)", styles["h1"]))
    story.append(
        table(
            [
                ["", "Vector", "Score"],
                ["Before", str(cvss.get("before_vector", "")), str(cvss.get("before_score"))],
                ["After", str(cvss.get("after_vector", "")), str(cvss.get("after_score"))],
            ],
            [1.0 * inch, 4.2 * inch, 1.0 * inch],
        )
    )
    story.append(Paragraph(str(cvss.get("rationale", "")), styles["body"]))

    story.append(Paragraph("4. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "python backend/scripts/captcha_gap_poc.py<br/>"
            "cd backend &amp;&amp; TURNSTILE_SKIP_VERIFY=1 node scripts/captcha_node_retest.js<br/>"
            "See also POC_CAPTCHA_GAP.md",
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
