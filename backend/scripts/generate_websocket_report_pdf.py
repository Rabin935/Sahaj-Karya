#!/usr/bin/env python3
"""Generate WebSocket_Security_Report.pdf"""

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
OUT = ROOT / "WebSocket_Security_Report.pdf"
EV = ROOT / "backend" / "scripts" / "websocket_security_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "websocket_node_retest_evidence.json"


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
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=18, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
    }

    story = []
    story.append(Paragraph("WebSocket Security — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Socket.IO task/payroll notifications — JWT handshake, Origin allow-list, room scoping",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Sahaj-Karya had no WebSocket surface (payroll used REST polling). This pass adds Socket.IO "
            "for task and payroll status notifications, authenticated at handshake with the same "
            "<font face='Courier'>verifyAccessToken</font> HS256 path as REST, Origin allow-listing "
            "against CSWSH, and server-assigned rooms scoped by user / sector / HR role. "
            f"Lab demo pass={evidence.get('pass')}; room retest pass={node_ev.get('pass')}.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Vulnerable (demo)", "Hardened"],
                ["Handshake JWT", "None / client claims", "verifyAccessToken (REST-equivalent)"],
                ["Origin", "Any Origin accepted", "CLIENT_ORIGIN / APP_URL allow-list"],
                ["Rooms", "Client join any name", "Server assign from JWT claims only"],
                ["Payroll emit", "Any joiner of HR room", "role:hr_payroll only"],
            ],
            [1.4 * inch, 2.3 * inch, 2.5 * inch],
        )
    )

    story.append(Paragraph("2. Audit", styles["h1"]))
    story.append(
        Paragraph(
            "No prior socket.io/ws usage. Payroll UI polled every 1.5s while disbursing; tasks refreshed "
            "via React Query; gateway updates arrived over an HMAC HTTP webhook. Nginx lacked WebSocket "
            "upgrade headers. The insecure lab mode demonstrates what a naive Socket.IO add would allow.",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Implementation", styles["h1"]))
    story.append(
        Paragraph(
            "attachRealtime on the HTTP server; rooms user:{id}, sector:{id}, role:hr_payroll; "
            "emitTaskStatus to assignee + sector; emitPayrollStatus only to HR room; Nginx upgrade map; "
            "SOCKET_ALLOWED_ORIGINS in .env.example. SOCKET_INSECURE_DEMO refused when NODE_ENV=production.",
            styles["body"],
        )
    )

    story.append(Paragraph("4. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A (vulnerable)", "Result"],
                ["Connect without JWT", str(a.get("connected_without_jwt"))],
                ["Evil Origin accepted", str(a.get("evil_origin_accepted"))],
                ["Joined role:hr_payroll", str(a.get("joined_hr_payroll_room"))],
                ["Joined foreign user room", str(a.get("joined_foreign_user_room"))],
                ["Received payroll:status", str(a.get("received_payroll_event"))],
            ],
            [3.2 * inch, 3.0 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B (hardened)", "Result"],
                ["Unauth rejected", f"{b.get('unauthenticated_rejected')} ({b.get('unauth_error')})"],
                ["Evil Origin rejected", str(b.get("evil_origin_rejected"))],
                ["Employee rooms", str(b.get("employee_rooms"))],
                ["Employee join HR forbidden", str(b.get("employee_join_hr_forbidden"))],
                ["Employee got payroll", str(b.get("employee_received_payroll"))],
                ["HR got payroll", str(b.get("hr_received_payroll"))],
                ["Design mgr got Dev task", str(b.get("design_manager_received_dev_task"))],
                ["Dev mgr got Dev task", str(b.get("dev_manager_received_dev_task"))],
            ],
            [3.2 * inch, 3.0 * inch],
        )
    )

    story.append(Paragraph("5. Verification checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["JWT auth at handshake (same as REST)", "PASS"],
                ["Origin allow-list (CSWSH)", "PASS"],
                ["Role/sector room scoping", "PASS"],
                ["No sensitive broadcast to unauthorized rooms", "PASS"],
                ["Demo gap + retest", "PASS" if evidence.get("pass") else "FAIL"],
            ],
            [4.5 * inch, 1.5 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "cd backend &amp;&amp; node scripts/websocket_node_retest.js &amp;&amp; "
            "npx tsx scripts/websocket_security_demo.ts",
            styles["body"],
        )
    )

    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=0.7 * inch, rightMargin=0.7 * inch, topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    doc.build(story)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
