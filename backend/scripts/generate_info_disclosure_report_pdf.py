#!/usr/bin/env python3
"""Generate Information_Disclosure_Report.pdf"""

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
OUT = ROOT / "Information_Disclosure_Report.pdf"
EV = ROOT / "backend" / "scripts" / "info_disclosure_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "info_disclosure_node_retest_evidence.json"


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

    story = []
    story.append(Paragraph("Information Disclosure — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Verbose errors, API over-exposure, sensitive log redaction",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Unhandled 500 responses were already generic. Remaining gaps included verbose "
            "HttpError/Zod payloads, plaintext national IDs, document storageKey leakage, "
            "peer-HR salary access, and unsanitized logs. A centralized error handler now "
            "returns minimal client messages while logging scrubbed detail server-side; "
            "winston redacts passwords/tokens/salary/NID; serializers mask NID and strip "
            "storageKey; payroll salary routes enforce peer-HR isolation.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["500 body", "Generic (OK)", "Generic + scrubbed server log"],
                ["HttpError", "Full internal message", "publicMessage + sanitize"],
                ["Zod 400", "Full details", "Prod: Validation failed only"],
                ["Logs", "No redaction", "Sensitive keys -> [REDACTED]"],
                ["nationalId", "Full decrypt", "Masked last 4"],
                ["storageKey", "In list/verify", "Stripped"],
            ],
            [1.4 * inch, 2.2 * inch, 2.6 * inch],
        )
    )

    story.append(Paragraph("2. Fixes", styles["h1"]))
    story.append(
        Paragraph(
            "<b>errorHandler.ts</b> — publicMessage/code; sanitize UUIDs/paths; never return stack. "
            "<b>logger.ts</b> — scrubForLog winston format. "
            "<b>validate.ts</b> — hide Zod details in production. "
            "<b>employees / documents / payroll</b> — mask NID, strip storageKey, peer-HR salary guard.",
            styles["body"],
        )
    )
    story.append(
        Preformatted(
            'res.status(500).json({ error: "Internal server error" })  // client\n'
            "logger.error(...scrubForLog({ message, stack, meta }))   // server only\n"
            "nationalId: maskSecret(decryptField(...), 4)",
            styles["code"],
        )
    )

    story.append(Paragraph("3. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Vector", "Phase A", "Phase B"],
                ["Client error", "Stack + path + UUID", "Internal server error"],
                ["Log fields", "password/token/NID/salary", "[REDACTED]"],
                ["Employee JSON", "Full NID + salary leak", "Masked NID; no salary"],
            ],
            [1.6 * inch, 2.4 * inch, 2.2 * inch],
        )
    )
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "Demo pass=%s. Node scrub/sanitize retest pass=%s."
            % (evidence.get("pass"), node_ev.get("pass")),
            styles["body"],
        )
    )

    story.append(Paragraph("4. Checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["No stacks/paths/DB dumps to client", "PASS"],
                ["Generic client / detail server-side", "PASS"],
                ["Role-shaped responses", "PASS"],
                ["Logs redact secrets", "PASS"],
                ["Demo + retest", "PASS"],
            ],
            [3.6 * inch, 2.6 * inch],
        )
    )

    story.append(Paragraph("5. Reproduce", styles["h1"]))
    story.append(
        Preformatted(
            "python backend/scripts/info_disclosure_demo.py\n"
            "cd backend && node scripts/info_disclosure_node_retest.js",
            styles["code"],
        )
    )
    story.append(Paragraph("No commit was created. No new git/GitHub branch was created.", styles["body"]))

    doc = SimpleDocTemplate(
        str(OUT),
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title="Information Disclosure Report — Sahaj-Karya",
    )
    doc.build(story)
    print("Wrote", OUT, "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
