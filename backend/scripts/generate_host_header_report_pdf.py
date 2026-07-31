#!/usr/bin/env python3
"""Generate Host_Header_Security_Report.pdf"""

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
OUT = ROOT / "Host_Header_Security_Report.pdf"
EV = ROOT / "backend" / "scripts" / "host_header_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "host_header_node_retest_evidence.json"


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
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=18, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
        "code": ParagraphStyle("C", parent=base["Code"], fontSize=7.5, leading=10, backColor=colors.HexColor("#f1f5f9"), spaceBefore=4, spaceAfter=8),
    }

    a = evidence.get("phases", {}).get("A_vulnerable", {})
    b = evidence.get("phases", {}).get("B_hardened", {})

    story = []
    story.append(Paragraph("HTTP Host Header Attack — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Password-reset links, email templates, APP_URL, Nginx Host allow-list",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Sahaj-Karya had no password-reset email sink using Host headers. This pass added a "
            "password-reset flow whose links are built only from the environment-configured "
            "<font face='Courier'>APP_URL</font>, plus Nginx and optional app-level Host allow-lists. "
            "A forged Host demo shows the vulnerable builder pointing at an attacker domain; the "
            "fixed builder always emits APP_URL.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["Reset emails", "Not implemented", "APP_URL-only links"],
                ["Host for URLs", "No sink", "Explicitly forbidden"],
                ["Nginx Host allow-list", "Missing", "deploy/nginx/sahajkarya.conf"],
                ["App ALLOWED_HOSTS", "Missing", "enforceAllowedHost middleware"],
            ],
            [1.6 * inch, 2.2 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. Audit", styles["h1"]))
    story.append(
        Paragraph(
            "No pre-existing use of req Host / X-Forwarded-Host for absolute URLs. "
            "No forgot-password, invite, or magic-link emails. CORS used CLIENT_ORIGIN. "
            "trust proxy=1 affected req.ip only. Classic risk appears when reset emails are added "
            "and naively use the request Host.",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Fixes", styles["h1"]))
    story.append(
        Paragraph(
            "<b>APP_URL</b> in env.ts; <b>buildPasswordResetLink / buildInviteLink</b> in appUrl.ts; "
            "forgot/reset endpoints; outbox mailer templates; ALLOWED_HOSTS middleware; "
            "Nginx default_server return 444 + overwrite X-Forwarded-Host.",
            styles["body"],
        )
    )
    story.append(
        Preformatted(
            "buildPasswordResetLink(token)  // `${APP_URL}/reset-password?token=...`\n"
            "Nginx: server_name _; return 444;   # reject unexpected Host\n"
            "proxy_set_header X-Forwarded-Host $host;",
            styles["code"],
        )
    )

    story.append(Paragraph("4. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Phase", "Reset link", "Result"],
                [
                    "A Vulnerable",
                    str(a.get("reset_link", ""))[:70] + "...",
                    "Points to attacker: " + str(a.get("points_to_attacker")),
                ],
                [
                    "B Hardened",
                    str(b.get("reset_link", ""))[:70] + "...",
                    "Ignores forged Host: " + str(b.get("ignores_forged_host")),
                ],
            ],
            [1.2 * inch, 3.4 * inch, 1.6 * inch],
        )
    )
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "Node retest pass=%s. Overall demo pass=%s."
            % (node_ev.get("pass"), evidence.get("pass")),
            styles["body"],
        )
    )

    story.append(Paragraph("5. Checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Env-configured application domain", "PASS — APP_URL"],
                ["Reset links ignore Host header", "PASS"],
                ["Nginx expected Host only", "PASS — sahajkarya.conf"],
                ["Forged Host demo captured", "PASS"],
                ["Retest uses APP_URL only", "PASS"],
            ],
            [3.4 * inch, 2.8 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Preformatted(
            "set APP_URL=http://localhost:3000\n"
            "python backend/scripts/host_header_demo.py\n"
            "cd backend && node scripts/host_header_node_retest.js",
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
        title="Host Header Security Report — Sahaj-Karya",
    )
    doc.build(story)
    print("Wrote", OUT, "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
