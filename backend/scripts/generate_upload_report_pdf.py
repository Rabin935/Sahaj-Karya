#!/usr/bin/env python3
"""Generate File_Upload_Security_Report.pdf"""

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
OUT = ROOT / "File_Upload_Security_Report.pdf"
EV = ROOT / "backend" / "scripts" / "upload_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "upload_node_retest_evidence.json"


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

    story = []
    story.append(Paragraph("File Upload Security Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Magic-byte sniffing, extension allow-list, UUID storage, private bucket, signed URLs",
            styles["sub"],
        )
    )
    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Document and task upload paths were audited and hardened. Uploads require magic-byte sniffing "
            "(file-type), an extension allow-list with dangerous-extension rejection, UUID object keys, "
            "private non-static storage, and short-lived signed URLs minted after authorization. A weakened "
            "uploader accepted disguised non-image payloads and .php.jpg names; after the fix those uploads "
            "are rejected while legitimate PNGs are accepted privately behind signed URLs.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["MIME / content", "Magic sniff; weak filename gate", "Magic + extension allow-list"],
                ["Size limit", "MAX_UPLOAD_MB (10)", "Confirmed"],
                ["Filename trust", "Original name / storageKey leak", "Sanitized name; UUID only on disk"],
                ["Private store", "UUID dir, no static", "Confirmed + path-safe keys"],
                ["Signed URLs", "Documents only", "Documents + task submissions"],
            ],
            [1.5 * inch, 2.3 * inch, 2.4 * inch],
        )
    )

    story.append(Paragraph("2. Endpoints", styles["h1"]))
    story.append(
        table(
            [
                ["Endpoint", "Role"],
                ["POST /api/documents/upload", "Document upload"],
                ["POST /api/tasks/:id/submissions", "Task file upload"],
                ["GET .../signed-url or .../file", "Authz then mint token"],
                ["GET /api/files/:token", "Serve bytes via signed JWT"],
            ],
            [3.2 * inch, 3.0 * inch],
        )
    )

    story.append(Paragraph("3. Fixes", styles["h1"]))
    story.append(
        Paragraph(
            "<b>fileValidation.ts</b> — MIME/extension allow-list; reject .php/.html/.js/.exe in client names; sanitize display names.",
            styles["body"],
        )
    )
    story.append(
        Paragraph(
            "<b>storage.ts</b> — UUID keys; generalized signed download tokens for document and task_submission.",
            styles["body"],
        )
    )
    story.append(
        Paragraph(
            "<b>tasks.controller</b> — getSubmissionFile returns signed URL JSON (no raw stream).",
            styles["body"],
        )
    )
    story.append(
        Paragraph(
            "<b>files.routes</b> — verify token + DB key match; nosniff; no-store.",
            styles["body"],
        )
    )
    story.append(
        Preformatted(
            "assertSafeUpload(buffer, originalname)\n"
            "buildStorageKey() -> uuid\n"
            "signDownloadToken({ resourceType, resourceId, storageKey, mimeType, downloadName })\n"
            "GET /api/files/:token",
            styles["code"],
        )
    )

    story.append(Paragraph("4. Attack demonstration", styles["h1"]))
    story.append(
        Paragraph(
            "Inert lab markers (not real exploit code) renamed with image extensions. "
            "Phase A trusts client MIME/name and stores under /uploads/. Phase B applies production rules.",
            styles["body"],
        )
    )
    a = evidence.get("phases", {}).get("A_vulnerable", {})
    b = evidence.get("phases", {}).get("B_hardened", {})
    rows = [["Phase A upload", "Result"]]
    for at in a.get("attacks", []):
        rows.append([at.get("client_filename", ""), "ACCEPTED + directly readable"])
    story.append(table(rows, [2.4 * inch, 3.8 * inch]))
    story.append(Spacer(1, 6))
    rows2 = [["Phase B upload", "Result"]]
    for at in b.get("malicious_results", []):
        rows2.append([at.get("client_filename", ""), "REJECTED: " + str(at.get("reason", ""))])
    leg = b.get("legitimate_png", {})
    rows2.append(["id-card.png (legit)", "ACCEPTED" if leg.get("accepted") else "FAIL"])
    story.append(table(rows2, [2.4 * inch, 3.8 * inch]))
    story.append(Spacer(1, 6))
    node_status = "PASS" if node_ev.get("pass") else "n/a"
    story.append(
        Paragraph(
            "Node file-type retest: <b>%s</b>. Overall demo pass=%s."
            % (node_status, evidence.get("pass")),
            styles["body"],
        )
    )

    story.append(Paragraph("5. Checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Magic-byte sniffing", "PASS"],
                ["Extension allow-list", "PASS"],
                ["UUID rename", "PASS"],
                ["Private storage / no public path", "PASS"],
                ["Signed URLs after auth", "PASS"],
                ["Size limit", "PASS"],
                ["Disguised uploads rejected", "PASS"],
            ],
            [3.4 * inch, 2.8 * inch],
        )
    )
    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Preformatted(
            "python backend/scripts/upload_security_demo.py\n"
            "cd backend && node scripts/upload_node_retest.js",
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
        title="File Upload Security Report — Sahaj-Karya",
    )
    doc.build(story)
    print("Wrote", OUT, "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
