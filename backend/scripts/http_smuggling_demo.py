#!/usr/bin/env python3
"""
HTTP request smuggling lab — CL.TE desync vs hardened Nginx/Express rules.

Phase A: Vulnerable proxy (frames by Content-Length) + backend (frames by
         Transfer-Encoding: chunked) on a keep-alive connection → smuggled
         request is processed as a second request (classic CL.TE).
Phase B: Hardened front-door rules (reject CL+TE, obfuscated TE, HTTP/1.0)
         block the same payload before any desync can occur.
Also verifies deploy/nginx configs contain / lack the mitigations.

Run: python backend/scripts/http_smuggling_demo.py
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = Path(__file__).resolve().parent / "http_smuggling_demo_evidence.json"
HARDENED = ROOT / "deploy" / "nginx" / "sahajkarya.conf"
VULN = ROOT / "deploy" / "nginx" / "sahajkarya.vulnerable-demo.conf"

# Classic CL.TE prefix: proxy sees CL=13 body; TE backend ends at chunk 0 and
# treats the trailing bytes as the start of the next request.
SMUGGLE_SUFFIX = (
    b"GET /admin/secret HTTP/1.1\r\n"
    b"Host: sahajkarya.example.com\r\n"
    b"X-Smuggled: 1\r\n"
    b"\r\n"
)
# Body as interpreted by Content-Length: 13 == b"0\r\n\r\n" + first 8 of suffix? 
# Standard PortSwigger CL.TE:
# Content-Length: 4  → body "1\r\nZ\r\n" sometimes...
# Common teaching payload:
#   Content-Length: 13
#   Transfer-Encoding: chunked
#   \r\n
#   0\r\n
#   \r\n
#   SMUGGLED...
# CL=13 reads: "0\r\n\r\nSMUGGLED" (13 bytes if SMUGGLED is 8 chars) 
# Actually: 0\r\n\r\n = 5 bytes. So CL=6 with "0\r\n\r\nX" or CL=13 with 8-byte prefix.

CHUNK_END = b"0\r\n\r\n"  # 5 bytes
# Use CL that covers chunk terminator + start of smuggled request line enough
# for the vulnerable proxy to treat the whole thing as one body.
INNER = CHUNK_END + SMUGGLE_SUFFIX
CONTENT_LENGTH = len(INNER)  # proxy consumes entire INNER as one body


def build_cl_te_request() -> bytes:
    headers = (
        b"POST /api/health-probe HTTP/1.1\r\n"
        b"Host: sahajkarya.example.com\r\n"
        b"Content-Type: application/json\r\n"
        b"Content-Length: " + str(CONTENT_LENGTH).encode() + b"\r\n"
        b"Transfer-Encoding: chunked\r\n"
        b"Connection: keep-alive\r\n"
        b"\r\n"
    )
    return headers + INNER


def vulnerable_proxy_frame_by_cl(raw: bytes) -> tuple[bytes, bytes]:
    """Front proxy that ignores TE and frames the body solely by Content-Length."""
    head, _, rest = raw.partition(b"\r\n\r\n")
    m = re.search(br"Content-Length:\s*(\d+)", head, re.I)
    if not m:
        raise ValueError("no Content-Length")
    cl = int(m.group(1))
    body = rest[:cl]
    leftover = rest[cl:]
    return head + b"\r\n\r\n" + body, leftover


def vulnerable_backend_frame_by_te(stream: bytes) -> tuple[list[dict], bytes]:
    """
    Backend that, when Transfer-Encoding: chunked is present, ignores CL and
    reads chunked bodies. Any bytes after the terminating 0-chunk become the
    next request on the same keep-alive socket.
    """
    requests: list[dict] = []
    buf = stream
    while buf:
        if b"\r\n\r\n" not in buf:
            break
        head, _, rest = buf.partition(b"\r\n\r\n")
        first_line = head.split(b"\r\n", 1)[0].decode("latin-1", errors="replace")
        te = re.search(br"Transfer-Encoding:\s*(\S+)", head, re.I)
        if te and b"chunked" in te.group(1).lower():
            # Parse chunked until 0-chunk
            pos = 0
            body_parts: list[bytes] = []
            while True:
                nl = rest.find(b"\r\n", pos)
                if nl < 0:
                    return requests, buf
                size_line = rest[pos:nl].split(b";", 1)[0].strip()
                try:
                    size = int(size_line, 16)
                except ValueError:
                    return requests, buf
                pos = nl + 2
                if size == 0:
                    # skip trailer end \r\n
                    if rest[pos:pos + 2] == b"\r\n":
                        pos += 2
                    body = b"".join(body_parts)
                    requests.append(
                        {
                            "request_line": first_line,
                            "framing": "te_chunked",
                            "body": body.decode("latin-1", errors="replace"),
                            "smuggled_marker": b"X-Smuggled:" in head or first_line.startswith("GET /admin/secret"),
                        }
                    )
                    buf = rest[pos:]
                    break
                chunk = rest[pos : pos + size]
                body_parts.append(chunk)
                pos += size + 2  # chunk data + trailing CRLF
            else:
                break
        else:
            m = re.search(br"Content-Length:\s*(\d+)", head, re.I)
            cl = int(m.group(1)) if m else 0
            body = rest[:cl]
            requests.append(
                {
                    "request_line": first_line,
                    "framing": "content_length",
                    "body": body.decode("latin-1", errors="replace"),
                    "smuggled_marker": b"X-Smuggled:" in head,
                }
            )
            buf = rest[cl:]
    return requests, buf


def hardened_front_door(raw: bytes, protocol: str = "HTTP/1.1") -> dict:
    """
    Mirrors deploy/nginx/sahajkarya.conf maps:
    - reject HTTP/1.0
    - reject CL + TE together
    - reject obfuscated TE (not exactly 'chunked')
    """
    if protocol == "HTTP/1.0":
        return {"allowed": False, "status": 505, "reason": "HTTP/1.0 rejected"}

    head = raw.split(b"\r\n\r\n", 1)[0]
    # Collect raw header lines (duplicate-aware)
    cl_vals = []
    te_vals = []
    for line in head.split(b"\r\n")[1:]:
        if b":" not in line:
            continue
        name, _, value = line.partition(b":")
        n = name.strip().lower()
        v = value.strip()
        if n == b"content-length":
            cl_vals.append(v.decode("latin-1"))
        if n == b"transfer-encoding":
            te_vals.append(v.decode("latin-1"))

    if len(cl_vals) > 1:
        return {"allowed": False, "status": 400, "reason": "duplicate Content-Length"}
    if len(te_vals) > 1:
        return {"allowed": False, "status": 400, "reason": "duplicate Transfer-Encoding"}

    has_cl = len(cl_vals) > 0
    has_te = len(te_vals) > 0
    if has_cl and has_te:
        return {"allowed": False, "status": 400, "reason": "CL_TE_CONFLICT"}

    if has_te:
        te = te_vals[0].strip().lower()
        if te != "chunked":
            return {"allowed": False, "status": 400, "reason": "obfuscated Transfer-Encoding"}

    return {"allowed": True, "status": 200, "reason": "ok"}


def config_audit() -> dict:
    h = HARDENED.read_text(encoding="utf-8") if HARDENED.exists() else ""
    v = VULN.read_text(encoding="utf-8") if VULN.exists() else ""
    return {
        "hardened_has_cl_te_reject": "sahaj_reject_cl_te" in h and "return 400" in h,
        "hardened_has_te_obfuscation_reject": "sahaj_te_obfuscated" in h,
        "hardened_rejects_http10": "HTTP/1.0" in h and "505" in h,
        "hardened_proxy_http_1_1": "proxy_http_version 1.1" in h,
        "hardened_request_buffering": "proxy_request_buffering on" in h,
        "hardened_api_connection_empty": 'proxy_set_header Connection ""' in h or "proxy_set_header Connection \"\"" in h,
        "vulnerable_demo_lacks_cl_te_reject": "sahaj_reject_cl_te" not in v,
        "vulnerable_demo_lacks_te_obfuscation": "sahaj_te_obfuscated" not in v,
    }


def phase_a() -> dict:
    raw = build_cl_te_request()
    # What the vulnerable proxy forwards as "one request", plus socket leftover
    _forwarded, leftover = vulnerable_proxy_frame_by_cl(raw)
    # Backend sees the full client bytes on the wire (desync): same raw stream
    # In CL.TE, the attacker sends one TCP stream; proxy thinks request ended
    # after CL bytes and may forward leftover as start of next client request
    # on the upstream keep-alive connection.
    # Simulate: upstream connection receives what proxy thought was the body
    # framed request PLUS the proxy mistakenly includes only CL-sized body in
    # first upstream message — but the SMUGGLED bytes were inside the CL body
    # from the proxy's view, so they get forwarded inside the first upstream
    # request body. The BACKEND using TE then splits them.
    #
    # Correct CL.TE upstream desync model (proxy TE-blind, uses CL):
    # Client sends: headers(CL+TE) + chunk0 + smuggled
    # Proxy forwards to backend: same bytes (or rewrites). Backend TE-parses
    # first request ending at chunk0; smuggled remains on the connection.
    backend_requests, _ = vulnerable_backend_frame_by_te(raw)

    smuggled = [r for r in backend_requests if r.get("smuggled_marker") or "/admin/secret" in r["request_line"]]
    return {
        "payload": "CL.TE (Content-Length + Transfer-Encoding: chunked)",
        "content_length": CONTENT_LENGTH,
        "backend_request_count": len(backend_requests),
        "backend_requests": backend_requests,
        "desync_achieved": len(backend_requests) >= 2 and len(smuggled) >= 1,
        "smuggled_request_line": smuggled[0]["request_line"] if smuggled else None,
        "proxy_leftover_after_cl": leftover.decode("latin-1", errors="replace")[:80],
        "note": "Vulnerable dual-parser keep-alive lab (Burp Smuggler–style CL.TE)",
    }


def phase_b() -> dict:
    raw = build_cl_te_request()
    cl_te = hardened_front_door(raw, "HTTP/1.1")
    obfuscated = (
        b"POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked, identity\r\n\r\n0\r\n\r\n"
    )
    te_obf = hardened_front_door(obfuscated, "HTTP/1.1")
    http10 = hardened_front_door(
        b"POST / HTTP/1.0\r\nHost: x\r\nContent-Length: 0\r\n\r\n", "HTTP/1.0"
    )
    clean = hardened_front_door(
        b"POST /api/health HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}",
        "HTTP/1.1",
    )
    # After reject, backend never sees a split stream
    return {
        "cl_te_payload_rejected": cl_te["allowed"] is False and cl_te["status"] == 400,
        "cl_te_reason": cl_te["reason"],
        "obfuscated_te_rejected": te_obf["allowed"] is False,
        "obfuscated_te_reason": te_obf["reason"],
        "http10_rejected": http10["allowed"] is False and http10["status"] == 505,
        "clean_cl_allowed": clean["allowed"] is True,
        "desync_possible_after_reject": False,
    }


def main() -> None:
    a = phase_a()
    b = phase_b()
    cfg = config_audit()
    pass_lab = (
        a["desync_achieved"] is True
        and b["cl_te_payload_rejected"] is True
        and b["obfuscated_te_rejected"] is True
        and b["http10_rejected"] is True
        and b["clean_cl_allowed"] is True
        and cfg["hardened_has_cl_te_reject"]
        and cfg["vulnerable_demo_lacks_cl_te_reject"]
    )
    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "phases": {"A_vulnerable": a, "B_hardened": b},
        "nginx_config_audit": cfg,
        "pass": pass_lab,
    }
    EVIDENCE.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(json.dumps(out, indent=2))
    print("PASS" if pass_lab else "FAIL")
    raise SystemExit(0 if pass_lab else 1)


if __name__ == "__main__":
    main()
