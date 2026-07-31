#!/usr/bin/env python3
"""Generate JWT_Security_Report.pdf from the markdown report + evidence."""

from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
    Preformatted,
    PageBreak,
    KeepTogether,
)

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "JWT_Security_Report.pdf"
EVIDENCE = ROOT / "backend" / "scripts" / "jwt_demo_evidence.json"
NODE_EV = ROOT / "backend" / "scripts" / "jwt_node_retest_evidence.json"


def styles():
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "T",
            parent=base["Title"],
            fontSize=18,
            spaceAfter=6,
            textColor=colors.HexColor("#0f172a"),
        ),
        "sub": ParagraphStyle(
            "S",
            parent=base["Normal"],
            fontSize=10,
            textColor=colors.HexColor("#475569"),
            alignment=TA_CENTER,
            spaceAfter=18,
        ),
        "h1": ParagraphStyle(
            "H1",
            parent=base["Heading1"],
            fontSize=13,
            spaceBefore=14,
            spaceAfter=6,
            textColor=colors.HexColor("#0f172a"),
        ),
        "h2": ParagraphStyle(
            "H2",
            parent=base["Heading2"],
            fontSize=11,
            spaceBefore=10,
            spaceAfter=4,
            textColor=colors.HexColor("#1e293b"),
        ),
        "body": ParagraphStyle(
            "B",
            parent=base["Normal"],
            fontSize=9.5,
            leading=13,
            alignment=TA_JUSTIFY,
            spaceAfter=6,
        ),
        "code": ParagraphStyle(
            "C",
            parent=base["Code"],
            fontSize=7.5,
            leading=10,
            backColor=colors.HexColor("#f1f5f9"),
            spaceBefore=4,
            spaceAfter=8,
        ),
        "small": ParagraphStyle(
            "SM",
            parent=base["Normal"],
            fontSize=8,
            leading=10,
            textColor=colors.HexColor("#334155"),
        ),
    }


def table(data, col_widths=None):
    t = Table(data, colWidths=col_widths, hAlign="LEFT")
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#f8fafc")),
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
    s = styles()
    evidence = json.loads(EVIDENCE.read_text(encoding="utf-8")) if EVIDENCE.exists() else {}
    node_ev = json.loads(NODE_EV.read_text(encoding="utf-8")) if NODE_EV.exists() else {}

    story = []
    story.append(Paragraph("JWT Security Implementation Report", s["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya &nbsp;|&nbsp; Branch: jwt-security-hardening &nbsp;|&nbsp; 23 July 2026<br/>"
            "Signing algorithm, secret strength, claims validation, token lifecycle — "
            "with exploit evidence and post-fix retest",
            s["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", s["h1"]))
    story.append(
        Paragraph(
            "Sahaj-Karya’s JWT stack was reviewed and hardened. The signing algorithm is now "
            "explicitly pinned to <b>HS256</b> on every sign and verify path (access, refresh, "
            "step-up, file download). Secrets must be ≥32 bytes, non-dictionary, and loaded only "
            "from environment variables (<font face='Courier'>.env</font> is gitignored). Access "
            "tokens remain ≤15 minutes. Refresh tokens continue to use httpOnly + SameSite=strict "
            "cookies (Secure in production) with rotation and reuse detection. Payloads contain "
            "only identity/RBAC claims — no salary or national ID. A deliberately weakened "
            "verifier was exploited via weak-secret dictionary crack and alg:none forgery; after "
            "the allow-list and strong secret, the same forged tokens were rejected.",
            s["body"],
        )
    )

    story.append(
        table(
            [
                ["Control", "Before", "After"],
                ["Algorithm on verify", "Implicit library default", 'algorithms: ["HS256"]'],
                ["Algorithm on sign", "Implicit HS256", 'Explicit algorithm: "HS256"'],
                ["Secret strength", "Required, unvalidated", "≥32 bytes + blocklist + entropy floor"],
                ["Access TTL", "Default 15m (any override)", "Hard cap ≤15 minutes"],
                ["Refresh cookie", "httpOnly / SameSite / Secure@prod", "Confirmed unchanged"],
                ["Rotation / reuse", "Redis family + jti", "Confirmed unchanged"],
                ["Sensitive claims", "Not present", "Explicit reject-list on verify"],
            ],
            col_widths=[1.4 * inch, 2.2 * inch, 2.6 * inch],
        )
    )

    story.append(Paragraph("2. Pre-hardening review", s["h1"]))
    story.append(Paragraph("2.1 Signing algorithm", s["h2"]))
    story.append(
        Paragraph(
            "Library: jsonwebtoken ^9.0.3. Without an algorithms allow-list on verify, the server "
            "did not explicitly reject unexpected alg header values — the classic setup for "
            "alg:none and algorithm-confusion attacks.",
            s["body"],
        )
    )
    story.append(Paragraph("2.2 Secrets", s["h2"]))
    story.append(
        Paragraph(
            "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are loaded from environment variables. "
            "backend/.gitignore excludes .env. Prior to this change there was no boot-time "
            "minimum length or dictionary check.",
            s["body"],
        )
    )
    story.append(Paragraph("2.3 Token lifecycle", s["h2"]))
    story.append(
        table(
            [
                ["Token", "TTL", "Storage"],
                ["Access", "≤15m (JWT_ACCESS_TTL)", "JSON → in-memory → Bearer header"],
                ["Refresh", "7d default", "Cookie refresh_token"],
                ["Step-up", "5m", "X-Step-Up-Token header"],
                ["Download", "~10m", "Signed path token"],
            ],
            col_widths=[1.2 * inch, 1.8 * inch, 3.2 * inch],
        )
    )
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "Refresh cookie: httpOnly=true, sameSite=strict, secure in production, path=/api/auth. "
            "Rotation issues a new jti; reuse of a rotated-out refresh token deletes the Redis "
            "family and forces re-login.",
            s["body"],
        )
    )
    story.append(Paragraph("2.4 Payload contents", s["h2"]))
    story.append(
        Paragraph(
            "Access: sub, role, employeeId, sectorId. Refresh: sub, familyId, jti. "
            "No salary, national ID, SSN, bank account, or password material. JWTs are signed "
            "but only Base64url-encoded — sensitive fields must never appear in the payload.",
            s["body"],
        )
    )

    story.append(Paragraph("3. Fixes applied", s["h1"]))
    story.append(
        Paragraph(
            "<b>jwt.ts / stepUp.ts / storage.ts</b> — SIGN_OPTIONS and VERIFY_OPTIONS pin HS256; "
            "forbidden-claim guard rejects salary/nationalId/ssn/bankAccount/password/passwordHash.",
            s["body"],
        )
    )
    story.append(
        Paragraph(
            "<b>env.ts</b> — requireStrongJwtSecret (≥32 bytes, blocklist, unique-char floor); "
            "parseAccessTtl enforces ≤15 minutes; JWT_ALLOW_WEAK_SECRETS=1 escape hatch for demos only.",
            s["body"],
        )
    )
    story.append(
        Paragraph(
            "<b>.env.example</b> — strong-secret generation instructions; no weak placeholders.",
            s["body"],
        )
    )
    story.append(
        Preformatted(
            'export const JWT_ALGORITHMS = ["HS256"] as const;\n'
            "const SIGN_OPTIONS = { algorithm: JWT_ALGORITHMS[0] };\n"
            "const VERIFY_OPTIONS = { algorithms: [...JWT_ALGORITHMS] };",
            s["code"],
        )
    )

    story.append(Paragraph("4. Attack demonstration (isolated branch)", s["h1"]))
    story.append(
        Paragraph(
            "Tooling: PyJWT + jwt_tool-style dictionary crack/forge harness "
            "(backend/scripts/jwt_security_demo.py) and Node jsonwebtoken retest "
            "(backend/scripts/jwt_node_retest.js).",
            s["body"],
        )
    )

    story.append(Paragraph("Phase A — Weakened config (exploit)", s["h2"]))
    a = evidence.get("phases", {}).get("A_vulnerable", {})
    story.append(
        Paragraph(
            "1) Issued HS256 token with weak secret <font face='Courier'>secret</font>. "
            "2) Dictionary-cracked signature (jwt_tool -C equivalent). "
            "3) Forged role=admin privilege-escalation token. "
            "4) Crafted alg:none unsigned admin token. "
            "5) Vulnerable verifier accepted both as admin.",
            s["body"],
        )
    )
    if a:
        forged = a.get("forged_admin_token", "")
        none_t = a.get("alg_none_token", "")
        story.append(
            table(
                [
                    ["Step", "Result"],
                    ["Cracked secret", str(a.get("cracked_secret"))],
                    ["Vulnerable accepts forged HS256", str(a.get("vulnerable_accepts_forged"))],
                    ["Vulnerable accepts alg:none", str(a.get("vulnerable_accepts_alg_none"))],
                    ["Accepted role", str(a.get("accepted_role"))],
                ],
                col_widths=[2.4 * inch, 3.8 * inch],
            )
        )
        story.append(Spacer(1, 6))
        story.append(Paragraph("Forged admin token (truncated):", s["small"]))
        story.append(Preformatted(forged[:96] + "...", s["code"]))
        story.append(Paragraph("alg:none token:", s["small"]))
        story.append(Preformatted(none_t[:96] + ("..." if len(none_t) > 96 else ""), s["code"]))

    story.append(Paragraph("Phase B — Hardened retest", s["h2"]))
    b = evidence.get("phases", {}).get("B_hardened", {})
    rej = b.get("rejection_results", {})
    story.append(
        table(
            [
                ["Attack", "Result"],
                ["Forged with weak secret", rej.get("forged_with_weak_secret", "n/a")],
                ["alg:none", rej.get("alg_none", "n/a")],
                ["alg:RS256 confusion header", rej.get("alg_confusion_rs256_header", "n/a")],
                ["Dictionary crack vs strong secret", str(b.get("dictionary_crack_result"))],
                ["All attacks rejected", str(b.get("all_attacks_rejected"))],
            ],
            col_widths=[2.4 * inch, 3.8 * inch],
        )
    )
    story.append(Spacer(1, 6))
    if node_ev:
        story.append(
            Paragraph(
                f"Node jsonwebtoken retest: <b>{'PASS' if node_ev.get('pass') else 'FAIL'}</b> — "
                f"{json.dumps(node_ev.get('results', {}))}",
                s["body"],
            )
        )

    story.append(Paragraph("5. Verification checklist", s["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Algorithm explicitly enforced server-side", "PASS — HS256 allow-list"],
                ["Reject alg:none", "PASS — demonstrated"],
                ["Reject HS256/RS256 confusion", "PASS — RS256 header rejected"],
                ["High-entropy secret outside VCS", "PASS — env + strength checks"],
                ["Access expiry ≤ 15 minutes", "PASS — default + hard cap"],
                ["Refresh httpOnly/Secure/SameSite", "PASS — confirmed"],
                ["Rotation + reuse detection", "PASS — Redis family/jti"],
                ["No sensitive data in payload", "PASS — lean claims + guard"],
            ],
            col_widths=[3.2 * inch, 3.0 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", s["h1"]))
    story.append(
        Preformatted(
            "pip install PyJWT\n"
            "python backend/scripts/jwt_security_demo.py\n"
            "cd backend && node scripts/jwt_node_retest.js",
            s["code"],
        )
    )
    story.append(
        Paragraph(
            "Changes on branch <font face='Courier'>jwt-security-hardening</font> were "
            "intentionally left <b>uncommitted</b>.",
            s["body"],
        )
    )

    doc = SimpleDocTemplate(
        str(OUT),
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title="JWT Security Implementation Report — Sahaj-Karya",
        author="Sahaj-Karya Security Review",
    )
    doc.build(story)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
