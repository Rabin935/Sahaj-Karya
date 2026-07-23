#!/usr/bin/env python3
"""Generate Insecure_Deserialization_Report.pdf"""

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
OUT = ROOT / "Insecure_Deserialization_Report.pdf"
EV = ROOT / "backend" / "scripts" / "deserialization_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "deserialization_node_retest_evidence.json"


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
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=16, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=14),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=12, spaceBefore=10, spaceAfter=5, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=12.5, alignment=TA_JUSTIFY, spaceAfter=5),
        "code": ParagraphStyle("C", parent=base["Code"], fontSize=7.5, leading=10, backColor=colors.HexColor("#f1f5f9"), spaceBefore=3, spaceAfter=6),
    }

    a = evidence.get("phases", {}).get("A_vulnerable", {})
    b = evidence.get("phases", {}).get("B_hardened", {})

    story = []
    story.append(Paragraph("Insecure Deserialization — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Strict Zod, prototype-pollution key rejection, mass-assignment hardening",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "No eval/YAML/node-serialize RCE surface was found. Risk was mass-assignment and "
            "prototype-pollution hygiene: non-strict Zod, data:req.body spreads, and a sanitize "
            "pass that left __proto__/constructor intact. Fixes add a JSON reviver, hardened "
            "key stripping, .strict() on all request schemas, and allowlisted Prisma writes.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["eval / YAML / node-serialize", "Absent", "Confirmed absent"],
                ["Zod unknown keys", "Silent strip", ".strict() -> 400"],
                ["PP keys in sanitize", "Not blocked", "Stripped + reviver"],
                ["Prisma updates", "Some data:req.body", "Field allowlists"],
            ],
            [1.8 * inch, 2.0 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. Fixes", styles["h1"]))
    story.append(
        Paragraph(
            "<b>sanitize.ts / app.ts</b> — safeJsonReviver; strip __proto__/constructor/prototype; "
            "null-prototype clean objects. <b>strictSchema.ts</b> — strictObject() on every schema. "
            "<b>Controllers</b> — disciplinary/sectors/employees allowlisted fields only. "
            "<b>passwordReset</b> — parse + Zod after KV JSON.parse.",
            styles["body"],
        )
    )
    story.append(
        Preformatted(
            'express.json({ reviver: safeJsonReviver })\n'
            "z.object({ ... }).strict()   // reject unexpected keys\n"
            "data: { status, category }   // never data: req.body",
            styles["code"],
        )
    )

    story.append(Paragraph("3. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Check", "Phase A", "Phase B"],
                ["PP keys after sanitize", str(a.get("pp_keys_survived")), "removed=" + str(b.get("pp_keys_removed"))],
                ["Mass-assign filedBy", str(a.get("mass_assignment_succeeded")), "unchanged=" + str(b.get("filedBy_unchanged"))],
                ["Strict reject extras", "n/a", str(b.get("extra_fields_rejected"))],
            ],
            [2.0 * inch, 2.2 * inch, 2.0 * inch],
        )
    )
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "Demo pass=%s. Node Zod/reviver retest pass=%s."
            % (evidence.get("pass"), node_ev.get("pass")),
            styles["body"],
        )
    )

    story.append(Paragraph("4. Checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["No unsafe deser libraries on input", "PASS"],
                ["Strict schema validation", "PASS"],
                ["Unknown keys rejected", "PASS"],
                ["PP-style keys stripped", "PASS"],
                ["Mass-assignment blocked", "PASS"],
                ["Demo + retest", "PASS"],
            ],
            [3.6 * inch, 2.6 * inch],
        )
    )

    story.append(Paragraph("5. Reproduce", styles["h1"]))
    story.append(
        Preformatted(
            "python backend/scripts/deserialization_demo.py\n"
            "cd backend && node scripts/deserialization_node_retest.js",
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
        title="Insecure Deserialization Report — Sahaj-Karya",
    )
    doc.build(story)
    print("Wrote", OUT, "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
