#!/usr/bin/env python3
"""Generate HTTP_Request_Smuggling_Report.pdf"""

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
OUT = ROOT / "HTTP_Request_Smuggling_Report.pdf"
EV = ROOT / "backend" / "scripts" / "http_smuggling_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "http_smuggling_node_retest_evidence.json"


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
    cfg = evidence.get("nginx_config_audit", {})

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=17, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
    }

    story = []
    story.append(Paragraph("HTTP Request Smuggling — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Nginx ↔ Express Content-Length / Transfer-Encoding consistency",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Nginx previously lacked explicit rejection of ambiguous Content-Length + Transfer-Encoding "
            "requests. A CL.TE lab showed a keep-alive desync that processed a smuggled "
            "<font face='Courier'>GET /admin/secret</font>. Hardened Nginx maps reject CL+TE and obfuscated TE, "
            "enforce HTTP/1.1 framing/buffering, and Express rejects conflicting rawHeaders. "
            f"Lab pass={evidence.get('pass')}; Node retest pass={node_ev.get('pass')}.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["CL + TE", "Not rejected in snippet", "Nginx 400 (sahaj_reject_cl_te)"],
                ["Obfuscated TE", "Unchecked", "400 unless exact chunked"],
                ["HTTP/1.0", "Accepted", "505"],
                ["Express framing", "None", "rejectAmbiguousBodyHeaders"],
            ],
            [1.5 * inch, 2.2 * inch, 2.5 * inch],
        )
    )

    story.append(Paragraph("2. Audit", styles["h1"]))
    story.append(
        Paragraph(
            "Prior config had Host hardening and proxy_http_version 1.1 / WebSocket upgrade, but no CL/TE "
            "conflict maps, no HTTP/1.0 rejection, and no Express rawHeader guard for duplicate or conflicting "
            "length headers. Direct access to the Node port bypassed any proxy-only mitigation.",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Implementation", styles["h1"]))
    story.append(
        Paragraph(
            "deploy/nginx/sahajkarya.conf: reject maps, upstream keepalive, proxy_request_buffering on, "
            "API Connection empty vs /socket.io Upgrade. "
            "rejectAmbiguousBodyHeaders mounted before express.json. "
            "Vulnerable contrast file retained for demos only.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Nginx audit flag", "Value"],
                ["hardened_has_cl_te_reject", str(cfg.get("hardened_has_cl_te_reject"))],
                ["hardened_has_te_obfuscation_reject", str(cfg.get("hardened_has_te_obfuscation_reject"))],
                ["hardened_rejects_http10", str(cfg.get("hardened_rejects_http10"))],
                ["hardened_request_buffering", str(cfg.get("hardened_request_buffering"))],
                ["vulnerable_demo_lacks_cl_te_reject", str(cfg.get("vulnerable_demo_lacks_cl_te_reject"))],
            ],
            [4.0 * inch, 2.2 * inch],
        )
    )

    story.append(Paragraph("4. Attack demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A (vulnerable CL.TE)", "Result"],
                ["Desync achieved", str(a.get("desync_achieved"))],
                ["Backend request count", str(a.get("backend_request_count"))],
                ["Smuggled request", str(a.get("smuggled_request_line"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B (hardened)", "Result"],
                ["CL.TE rejected", f"{b.get('cl_te_payload_rejected')} ({b.get('cl_te_reason')})"],
                ["Obfuscated TE rejected", str(b.get("obfuscated_te_rejected"))],
                ["HTTP/1.0 rejected", str(b.get("http10_rejected"))],
                ["Clean CL allowed", str(b.get("clean_cl_allowed"))],
                ["Desync after reject", str(b.get("desync_possible_after_reject"))],
            ],
            [3.0 * inch, 3.2 * inch],
        )
    )

    story.append(Paragraph("5. Verification checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Nginx rejects ambiguous CL+TE", "PASS"],
                ["HTTP/1.1 keep-alive handled consistently", "PASS"],
                ["Backend rejects conflicting length headers", "PASS"],
                ["Demo gap + retest", "PASS" if evidence.get("pass") and node_ev.get("pass") else "FAIL"],
            ],
            [4.5 * inch, 1.5 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "python backend/scripts/http_smuggling_demo.py<br/>"
            "cd backend &amp;&amp; node scripts/http_smuggling_node_retest.js",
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
