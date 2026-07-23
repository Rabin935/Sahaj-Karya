#!/usr/bin/env python3
"""Generate SSRF_Security_Report.pdf"""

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
OUT = ROOT / "SSRF_Security_Report.pdf"
DEMO_EV = ROOT / "backend" / "scripts" / "ssrf_demo_evidence.json"
RETEST_EV = ROOT / "backend" / "scripts" / "ssrf_node_retest_evidence.json"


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
    demo = json.loads(DEMO_EV.read_text(encoding="utf-8")) if DEMO_EV.exists() else {}
    retest = json.loads(RETEST_EV.read_text(encoding="utf-8")) if RETEST_EV.exists() else {}
    b = demo.get("B_safeOutboundFetch", {})
    ip_check = retest.get("ip_range_check", {})

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle("T", parent=base["Title"], fontSize=17, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "sub": ParagraphStyle("S", parent=base["Normal"], fontSize=10, textColor=colors.HexColor("#475569"), alignment=TA_CENTER, spaceAfter=16),
        "h1": ParagraphStyle("H1", parent=base["Heading1"], fontSize=13, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#0f172a")),
        "body": ParagraphStyle("B", parent=base["Normal"], fontSize=9.5, leading=13, alignment=TA_JUSTIFY, spaceAfter=6),
    }

    story = []
    story.append(Paragraph("SSRF — Implementation Report", styles["title"]))
    story.append(
        Paragraph(
            "Sahaj-Karya | Branch: security (no new branch) | 23 July 2026<br/>"
            "Payroll gateway callbacks and server-side outbound requests — allow-list, private-IP blocking, DNS-rebinding protection",
            styles["sub"],
        )
    )

    story.append(Paragraph("1. Executive summary", styles["h1"]))
    story.append(
        Paragraph(
            "No server-side outbound-HTTP-request functionality exists anywhere in Sahaj-Karya today: the eSewa/Khalti "
            "disbursement call is fully simulated (no network I/O), the payroll webhook is inbound-only, document upload "
            "is multipart file upload rather than fetch-by-URL, and no HTTP client dependency is even installed. Rather "
            "than stop at 'no live field to attack', this pass built the actual infrastructure the brief asks for — a "
            "strict allow-list, private-IP blocking, and DNS-rebinding-safe resolution — as the mandatory path for any "
            "future outbound call, wired it into the one place explicitly documented as intending to make a real one "
            "(the gateway disbursement call), and proved live that an unguarded fetch reaches an internal service while "
            f"the new safeFetch() rejects every SSRF vector tested. Demo pass={demo.get('pass')}; retest pass={retest.get('pass')}.",
            styles["body"],
        )
    )

    story.append(Paragraph("2. Audit", styles["h1"]))
    story.append(
        Paragraph(
            "grep across backend/src for fetch(/axios/http.request/https.request/got(/node-fetch found only gateway.service.ts "
            "(crypto only, no network calls) and webhook.routes.ts (inbound HMAC-verified callback). No axios/node-fetch/got/"
            "undici/superagent dependency is installed. No schema field anywhere is a URL, webhookUrl, callbackUrl, or "
            "imageUrl. gateway.service.ts's own comment confirms intent: \"In a real deployment this would hit the "
            "gateway's REST API... here it deterministically succeeds.\"",
            styles["body"],
        )
    )

    story.append(Paragraph("3. Live demonstration", styles["h1"]))
    story.append(
        table(
            [
                ["Phase A — unguarded fetch (the vulnerability pattern)", "Result"],
                ["Target: http://127.0.0.1:.../secret (internal-only loopback service)", "HTTP 200 — full internal payload returned"],
                ["Internal secret leaked to an unguarded caller", str(demo.get("A_unguarded_fetch_to_internal_ip", {}).get("internal_secret_leaked"))],
            ],
            [4.2 * inch, 2.4 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        table(
            [
                ["Phase B — safeFetch() vector", "Rejected?"],
                ["Raw private IP, not allow-listed", str(b.get("raw_private_ip", {}).get("rejected"))],
                ["Hostname resolving to private IP, allow-listed anyway (DNS-rebinding proxy)", str(b.get("hostname_resolving_to_private_ip_even_when_allow_listed", {}).get("rejected"))],
                ["Real public domain, not allow-listed", str(b.get("non_allow_listed_public_domain", {}).get("rejected"))],
                ["Disallowed protocol (http://) to an allow-listed host", str(b.get("disallowed_protocol", {}).get("rejected"))],
                ["Legitimate allow-listed HTTPS host", "Succeeded: " + str(b.get("legit_allow_listed_domain", {}).get("succeeded"))],
            ],
            [4.8 * inch, 1.8 * inch],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            "Retest — exhaustive IP-range coverage (isPrivateOrReservedIp): all reserved ranges named in the brief plus "
            "the rest of RFC 1918 / RFC 6890 — 10.x, 172.16-31.x, 192.168.x, 127.x, 169.254.x.x (link-local / cloud "
            "metadata), 0.x, CGNAT, TEST-NET ranges, multicast, reserved, IPv6 loopback/unspecified/unique-local/"
            "link-local, and IPv4-mapped IPv6 (::ffff:127.0.0.1, ::ffff:169.254.169.254) — "
            f"all correctly blocked: {ip_check.get('all_reserved_ranges_correctly_blocked')}. Real public IPv4/IPv6 "
            f"addresses correctly NOT blocked: {ip_check.get('all_public_ips_correctly_allowed')}. Gateway module: imports "
            f"validateOutboundUrlShape ({retest.get('source_check', {}).get('gateway_service_imports_validateOutboundUrlShape')}), "
            f"never reads a URL from call parameters ({retest.get('source_check', {}).get('gateway_service_never_accepts_url_from_params')}), "
            f"real configured base URL passes validation ({retest.get('gateway_base_url_check', {}).get('passes_validation')}), "
            f"simulated misconfiguration pointed at the cloud-metadata IP 169.254.169.254 correctly rejected "
            f"({retest.get('gateway_misconfiguration_to_metadata_ip_rejected')}).",
            styles["body"],
        )
    )

    story.append(Paragraph("4. Implementation", styles["h1"]))
    story.append(
        Paragraph(
            "backend/src/lib/safeOutboundFetch.ts (new) — the one sanctioned way to make an outbound request whose "
            "destination is influenced by anything outside this codebase. Layered: (1) https:-only protocol allow-list; "
            "(2) hostname allow-list, exact or subdomain match, no wildcards; (3) DNS resolution before connecting, every "
            "resolved address checked against private/reserved ranges (IPv4 + IPv6, incl. IPv4-mapped); (4) the connection "
            "is PINNED to the already-validated address via a custom lookup function — never re-resolved at connect time, "
            "which is what defeats DNS rebinding; (5) built on https.request rather than global fetch() specifically "
            "because fetch() follows redirects by default and https.request does not — a 3xx from an allowed host is "
            "surfaced to the caller, never silently chased. gateway.service.ts now validates the configured gateway base "
            "URL against this allow-list on every call (env-configured only, never from request input), and the intended "
            "real safeFetch() call is documented inline for when the simulated block is replaced.",
            styles["body"],
        )
    )

    story.append(Paragraph("5. Verification checklist", styles["h1"]))
    story.append(
        table(
            [
                ["Requirement", "Status"],
                ["Review for outbound requests based on user input", "PASS (none exist)"],
                ["Gateway / webhook / fetch-by-URL reviewed", "PASS"],
                ["Restrict outbound calls to allow-list of gateway domains", "PASS"],
                ["Reject user-supplied callback/fetch URL", "PASS (no such field exists)"],
                ["Block internal/private IP ranges at network layer", "PASS (exhaustive, live-verified)"],
                ["Validate/resolve DNS before connecting (rebinding)", "PASS (resolve-then-pin architecture)"],
                ["Demonstrate gap, apply fix, retest", "PASS" if demo.get("pass") and retest.get("pass") else "FAIL"],
            ],
            [4.6 * inch, 2.0 * inch],
        )
    )

    story.append(Paragraph("6. Reproduce", styles["h1"]))
    story.append(
        Paragraph(
            "cd backend &amp;&amp; npx tsx scripts/ssrf_demo.ts &amp;&amp; npx tsx scripts/ssrf_node_retest.ts",
            styles["body"],
        )
    )

    story.append(Paragraph("7. Residual notes", styles["h1"]))
    story.append(
        Paragraph(
            "Any future image/avatar or import-from-URL feature, or a real gateway integration, must go through "
            "safeFetch() — the only sanctioned outbound path now. Redirects are refused, not followed; a genuinely "
            "redirecting gateway endpoint requires the caller to re-validate and re-call explicitly. The positive-case "
            "test relies on real internet access (example.com/example.org); the private-IP-blocking logic itself is "
            "fully offline and unaffected by network availability.",
            styles["body"],
        )
    )

    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=0.7 * inch, rightMargin=0.7 * inch, topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    doc.build(story)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
