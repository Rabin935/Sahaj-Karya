#!/usr/bin/env python3
"""File-upload security demo for Sahaj-Karya (inert marker payloads only)."""
from __future__ import annotations
import json, re, time, uuid
from pathlib import Path

EVIDENCE_PATH = Path(__file__).resolve().parent / "upload_demo_evidence.json"
DEMO_DIR = Path(__file__).resolve().parent / "_upload_demo_workdir"

PNG_BYTES = bytes([
    0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0x00,0x00,0x00,0x0D,0x49,0x48,0x44,0x52,
    0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x02,0x00,0x00,0x00,0x90,0x77,0x53,
    0xDE,0x00,0x00,0x00,0x0C,0x49,0x44,0x41,0x54,0x08,0xD7,0x63,0xF8,0xCF,0xC0,0x00,
    0x00,0x00,0x03,0x00,0x01,0x00,0x05,0xFE,0xD4,0xEF,0x00,0x00,0x00,0x00,0x49,0x45,
    0x4E,0x44,0xAE,0x42,0x60,0x82,
])
# Inert markers that are NOT valid images — stand in for disguised script/HTML uploads.
SCRIPT_MARKER = b"SAHAJ_LAB_FAKE_SCRIPT_PAYLOAD_NOT_EXECUTABLE"
MARKUP_MARKER = b"SAHAJ_LAB_FAKE_MARKUP_PAYLOAD_NOT_EXECUTABLE"

ALLOWED_MIME = {"image/png":{"png"},"image/jpeg":{"jpg","jpeg"},"image/webp":{"webp"},"image/gif":{"gif"},"application/pdf":{"pdf"}}
DANGEROUS_EXT = {"php","phtml","html","htm","js","exe","sh","asp","aspx","svg"}

def sniff_mime(data: bytes):
    if data.startswith(b"\x89PNG\r\n\x1a\n"): return "image/png","png"
    if data.startswith(b"\xff\xd8\xff"): return "image/jpeg","jpg"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"): return "image/gif","gif"
    if data.startswith(b"%PDF"): return "application/pdf","pdf"
    if len(data)>=12 and data[0:4]==b"RIFF" and data[8:12]==b"WEBP": return "image/webp","webp"
    return None, None

def vulnerable_upload(original_name, client_mime, data, public_root):
    public_root.mkdir(parents=True, exist_ok=True)
    dest = public_root / Path(original_name).name
    dest.write_bytes(data)
    return {"accepted": True, "stored_as": str(dest), "public_url": f"/uploads/{dest.name}",
            "trusted_client_mime": client_mime, "bytes_on_disk": len(data),
            "content_prefix": data[:40].decode("latin-1", errors="replace")}

def hardened_assert_safe(original_name, data):
    mime, ext = sniff_mime(data)
    if not mime or mime not in ALLOWED_MIME:
        return {"accepted": False, "reason": "magic-byte sniff failed / MIME not allow-listed"}
    parts = Path(original_name).name.lower().split(".")[1:]
    if not parts: return {"accepted": False, "reason": "missing extension"}
    for p in parts:
        if p in DANGEROUS_EXT: return {"accepted": False, "reason": f"dangerous extension .{p}"}
    last = parts[-1]
    if last not in ALLOWED_MIME[mime] and not (mime=="image/jpeg" and last in {"jpg","jpeg"}):
        return {"accepted": False, "reason": f"extension .{last} mismatch / not allow-listed for {mime}"}
    storage_key = str(uuid.uuid4())
    return {"accepted": True, "mime": mime, "ext": ext, "storage_key": storage_key,
            "safe_name": re.sub(r"[^\w.\- ]+", "_", Path(original_name).stem)[:160] + f".{ext}"}

def private_store_and_signed_access(storage_key, data, private_root):
    private_root.mkdir(parents=True, exist_ok=True)
    path = private_root / storage_key
    path.write_bytes(data)
    return {"disk_path": str(path), "direct_public_path_exposed": False,
            "direct_url_would_be": f"/uploads/{storage_key}",
            "signed_url_pattern": f"/api/files/signed.{uuid.uuid4().hex}",
            "access_model": "authorization check -> mint short-lived token -> GET /api/files/:token"}

def main():
    DEMO_DIR.mkdir(parents=True, exist_ok=True)
    vul_root, priv_root = DEMO_DIR/"vulnerable_public", DEMO_DIR/"private_bucket"
    for root in (vul_root, priv_root):
        if root.exists():
            for p in root.iterdir(): p.unlink()
    evidence = {"timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "branch_note": "worked on existing branch; no new git branch created",
                "payload_note": "inert lab markers only (no real script/HTML exploit code)", "phases": {}}
    print("="*72); print("PHASE A - Vulnerable uploader"); print("="*72)
    attacks = [
        ("shell.jpg","image/jpeg",SCRIPT_MARKER,"Disguised non-image payload named .jpg"),
        ("cert.png","image/png",MARKUP_MARKER,"Disguised non-image payload named .png"),
        ("photo.php.jpg","image/jpeg",SCRIPT_MARKER,"Double-extension .php.jpg with non-image bytes"),
        ("id-card.php.jpg","image/jpeg",PNG_BYTES,"Valid PNG bytes with dangerous .php.jpg name"),
    ]
    phase_a=[]
    for name,mime,data,desc in attacks:
        result=vulnerable_upload(name,mime,data,vul_root)
        stored=Path(result["stored_as"])
        entry={"description":desc,"client_filename":name,"client_mime":mime,**result,
               "directly_accessible_from_disk": stored.is_file() and stored.read_bytes()==data}
        phase_a.append(entry)
        print(f"[A] ACCEPTED {desc}"); print(f"    public_url={result['public_url']}")
    evidence["phases"]["A_vulnerable"]={"attacks":phase_a,"all_malicious_accepted":all(a["accepted"] for a in phase_a)}
    print(); print("="*72); print("PHASE B - Hardened"); print("="*72)
    phase_b=[]
    for name,mime,data,desc in attacks:
        check=hardened_assert_safe(name,data)
        phase_b.append({"description":desc,"client_filename":name,"client_mime":mime,**check})
        print(f"[B] {'ACCEPTED' if check['accepted'] else 'REJECTED'} {desc} -> {check.get('reason', check.get('storage_key'))}")
    legit=hardened_assert_safe("id-card.png", PNG_BYTES)
    print(f"[B] Legitimate PNG -> accepted={legit['accepted']}")
    access=private_store_and_signed_access(legit["storage_key"], PNG_BYTES, priv_root) if legit.get("accepted") else None
    all_rejected=all(not x["accepted"] for x in phase_b)
    evidence["phases"]["B_hardened"]={"malicious_results":phase_b,"all_malicious_rejected":all_rejected,
        "legitimate_png":legit,"private_signed_access":access,
        "controls":["magic-byte content sniffing","extension allow-list","UUID rename","private directory","signed URLs after auth"]}
    evidence["pass"]=all_rejected and bool(legit.get("accepted")) and access is not None
    EVIDENCE_PATH.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print(f"Evidence -> {EVIDENCE_PATH}"); print("PASS" if evidence["pass"] else "FAIL")
    return 0 if evidence["pass"] else 1

if __name__=="__main__":
    raise SystemExit(main())

