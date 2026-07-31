#!/usr/bin/env python3
"""Generate CSS_Injection_DOM_XSS_Report.pdf"""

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
OUT = ROOT / "CSS_Injection_DOM_XSS_Report.pdf"
EV = ROOT / "backend" / "scripts" / "xss_css_injection_demo_evidence.json"
NE = ROOT / "backend" / "scripts" / "xss_css_injection_node_retest_evidence.json"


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
    src = node_ev.get("source_check", {})

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=17, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
        "mono": ParagraphStyle("M", parent=base["Normal"], fontName="Courier", fontSize=7.5, leading=10, spaceAfter=6, textColor=colors.HexColor("#334155")),
    }

    story = []
    story.append(Paragraph("CSS Injection &amp; DOM-Based Vulnerabilities — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Stored XSS / CSS-injection review of comments, disciplinary descriptions, task notes; DOM sinks; CSP hardening",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "Most free-text fields (review comments, task submission notes, review comments, leave reason) were already "
            "sanitized on write with <font face='Courier'>sanitizePlainText()</font> (DOMPurify, all tags/attributes "
            "stripped). Two fields were missed: <font face='Courier'>DisciplinaryCase.description</font> and "
            "<font face='Courier'>Task.description</font> — both stored raw. No <font face='Courier'>innerHTML</font> / "
            "<font face='Courier'>dangerouslySetInnerHTML</font> or user-controlled CSS/style sink exists in the frontend "
            "today (React escapes all rendered text by default), so this was a data-layer stored-XSS/CSS-injection defect "
            "rather than an actively executing one — but the raw payload was persisted and returned verbatim by the API, "
            f"ready to execute the moment any future render path (export, email, non-React client) consumed it. "
            f"Demo pass={evidence.get('pass')}; retest pass={node_ev.get('pass')}.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Field", "Endpoint", "Sanitized before this fix?"],
                ["PerformanceReview.comments", "POST /api/reviews", "Yes (pre-existing)"],
                ["TaskSubmission.notes / reviewComment", "POST /api/tasks/.../submissions[/review]", "Yes (pre-existing)"],
                ["LeaveRequest.reason", "POST /api/leave", "Yes (pre-existing)"],
                ["DisciplinaryCase.description", "POST /api/disciplinary", "No — fixed in this pass"],
                ["Task.description", "POST /api/tasks", "No — fixed in this pass"],
            ],
            [2.3 * inch, 2.6 * inch, 1.8 * inch],
        )
    )

    story.append(Paragraph("2. Audit findings", styles["h1"]))
    story.append(
        Paragraph(
            "<b>DOM sinks:</b> grep across frontend/src for innerHTML, dangerouslySetInnerHTML, outerHTML, document.write, "
            "insertAdjacentHTML returned no matches — every field is rendered via plain JSX text interpolation. "
            "<b>CSS-injection sinks:</b> the only dynamic style={{...}} usages (StatusBadge, StatCard) source their "
            "values from fixed, developer-controlled constants (a closed-enum lookup table / hex literals passed by "
            "callers), never from raw user input — no path for attacker CSS today. <b>Server-side:</b> "
            "disciplinary.controller.ts:createCase called encryptField(description) directly with no sanitization; "
            "tasks.controller.ts:createTask passed description straight through to Prisma. The Prisma schema's own doc "
            "comments already flagged the other four fields as sanitized but said nothing next to these two — a strong "
            "signal the omission was accidental.",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Attack demonstration", styles["h1"]))
    story.append(
        Paragraph(
            "No local Postgres was available, so the harness calls the real sanitizePlainText / encryptField / decryptField "
            "library functions and the real controller source directly. Postgres does not escape TEXT columns, so this "
            "reproduces exactly what would be persisted and returned by the API.",
            styles["body"],
        )
    )
    story.append(
        table(
            [
                ["Phase A (vulnerable)", "Result"],
                ["Disciplinary payload survives encrypt/decrypt round-trip intact", str(a.get("disciplinary_payload_survived_intact"))],
                ["Task payload (CSS @import exfil) survives passthrough intact", str(a.get("task_payload_survived_intact"))],
            ],
            [4.2 * inch, 2.0 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B (hardened)", "Result"],
                ["Disciplinary description tags stripped after sanitizePlainText", str(b.get("disciplinary_tags_stripped"))],
                ["Task description tags stripped after sanitizePlainText", str(b.get("task_tags_stripped"))],
                ["Task CSS @import / exfil domain removed", str(b.get("task_css_import_removed"))],
            ],
            [4.2 * inch, 2.0 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Retest against live source", "Result"],
                ["disciplinary.controller.ts calls sanitizePlainText(description)", str(src.get("disciplinary_controller_calls_sanitizePlainText"))],
                ["disciplinary.controller.ts no longer encrypts raw input", str(src.get("disciplinary_controller_no_longer_encrypts_raw_input"))],
                ["tasks.controller.ts calls sanitizePlainText(description)", str(src.get("tasks_controller_calls_sanitizePlainText"))],
            ],
            [4.2 * inch, 2.0 * inch],
        )
    )

    story.append(Paragraph("4. Implementation", styles["h1"]))
    story.append(
        Paragraph(
            "<b>Sanitize on write:</b> both controllers now call sanitizePlainText() before persisting; the disciplinary "
            "create response echoes the sanitized value, not raw client input; Prisma schema doc comments updated to "
            "flag both fields as sanitized. "
            "<b>Backend CSP</b> (app.ts): Helmet's default replaced with an explicit fully locked-down policy — every "
            "directive 'none'/'self', no unsafe-inline anywhere, since this is a pure JSON API. "
            "<b>Frontend CSP</b> (src/proxy.ts, new — Next.js 16 renamed middleware.ts to proxy.ts): per-request random "
            "nonce; script-src 'self' 'nonce-&lt;value&gt;' 'strict-dynamic' (+ unsafe-eval only in dev, required by "
            "React's dev error-stack reconstruction); style-src 'self' 'nonce-&lt;value&gt;' — no unsafe-inline in "
            "either directive in any environment; connect-src scoped to 'self' plus the configured API/WebSocket origin. "
            "layout.tsx reads the nonce via headers() and forwards it to next-themes' ThemeProvider (its FOUC-prevention "
            "script accepts a nonce prop natively). next.config.ts adds the static headers that don't need a nonce: "
            "X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy.",
            styles["body"],
        )
    )
    story.append(
        Paragraph(
            "Verified against a local `next dev` run — response header:",
            styles["body"],
        )
    )
    story.append(
        Paragraph(
            "content-security-policy: default-src 'self'; script-src 'self' 'nonce-&lt;redacted&gt;' 'strict-dynamic' "
            "'unsafe-eval'; style-src 'self' 'nonce-&lt;redacted&gt;'; img-src 'self' blob: data:; font-src 'self'; "
            "connect-src 'self' http://localhost:4000 ws://localhost:4000; object-src 'none'; base-uri 'self'; "
            "form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests;",
            styles["mono"],
        )
    )
    story.append(
        Paragraph(
            "Every &lt;script&gt; tag Next.js emitted (framework chunks, page bundles, inline hydration/theme-bootstrap "
            "script) carried the matching nonce attribute automatically. /login, /dashboard, /tasks, /disciplinary all "
            "returned 200 with expected content under the new policy — no regression. Full browser console CSP-violation "
            "inspection was not possible in this environment (no Playwright browser binaries available); verification "
            "here relied on direct HTTP response/HTML inspection.",
            styles["body"],
        )
    )

    story.append(Paragraph("5. Verification checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Scan for innerHTML / dangerouslySetInnerHTML / unsafe DOM writes", "PASS (none found)"],
                ["Scan for user-controlled style attributes / CSS injection sinks", "PASS (none found)"],
                ["All named rich-text fields sanitized server-side before storage", "PASS (2 gaps found + fixed)"],
                ["Stored XSS / CSS-injection payload demonstrated pre-fix", "PASS" if evidence.get("pass") else "FAIL"],
                ["Retest confirms payload neutralized post-fix", "PASS" if node_ev.get("pass") else "FAIL"],
                ["Strict CSP restricting script-src/style-src to trusted origins", "PASS"],
                ["Frontend renders correctly under new CSP", "PASS"],
            ],
            [4.5 * inch, 1.5 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "cd backend &amp;&amp; npx tsx scripts/xss_css_injection_demo.ts &amp;&amp; "
            "node scripts/xss_css_injection_node_retest.js",
            styles["body"],
        )
    )

    story.append(Paragraph("7. Residual notes", styles["h1"]))
    story.append(
        Paragraph(
            "Employee.fullName/.position and Sector.name are Zod-validated but not run through sanitizePlainText — "
            "out of the named scope and lower risk (short, format-constrained fields), but apply the same treatment if "
            "they ever hold arbitrary free text. Nonce-based CSP forces dynamic rendering for pages that read it; the "
            "public /login page is the only route that loses static optimization in this app. This was a "
            "defense-in-depth pass, not a fix for an actively exploitable browser vulnerability — the value is closing "
            "the gap at the data layer before any future render path can turn it into one.",
            styles["body"],
        )
    )

    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=0.7 * inch, rightMargin=0.7 * inch, topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    doc.build(story)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
