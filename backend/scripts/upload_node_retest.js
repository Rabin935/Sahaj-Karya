const fs = require("fs");
const path = require("path");
const FileType = require("file-type");
const ALLOWED = new Set(["image/png","image/jpeg","image/webp","image/gif","application/pdf"]);
const DANGEROUS = new Set(["php","html","htm","js","exe","sh","asp","aspx","svg","phtml"]);
const PNG = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d,0x49,0x48,0x44,0x52,0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x02,0x00,0x00,0x00,0x90,0x77,0x53,0xde,0x00,0x00,0x00,0x0c,0x49,0x44,0x41,0x54,0x08,0xd7,0x63,0xf8,0xcf,0xc0,0x00,0x00,0x00,0x03,0x00,0x01,0x00,0x05,0xfe,0xd4,0xef,0x00,0x00,0x00,0x00,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82]);
const SCRIPT_MARKER = Buffer.from("SAHAJ_LAB_FAKE_SCRIPT_PAYLOAD_NOT_EXECUTABLE");
const MARKUP_MARKER = Buffer.from("SAHAJ_LAB_FAKE_MARKUP_PAYLOAD_NOT_EXECUTABLE");
async function check(name, buf) {
  const detected = await FileType.fromBuffer(buf);
  if (!detected || !ALLOWED.has(detected.mime)) return { accepted: false, reason: "magic/MIME rejected", detected: detected || null };
  const parts = path.basename(name).toLowerCase().split(".").slice(1);
  for (const p of parts) if (DANGEROUS.has(p)) return { accepted: false, reason: "dangerous ." + p, detected };
  const last = parts[parts.length - 1];
  const okExt = detected.ext === last || (detected.mime === "image/jpeg" && (last === "jpg" || last === "jpeg"));
  if (!okExt) return { accepted: false, reason: "extension mismatch", detected };
  return { accepted: true, detected };
}
(async () => {
  const cases = [
    ["shell.jpg", SCRIPT_MARKER],
    ["cert.png", MARKUP_MARKER],
    ["photo.php.jpg", SCRIPT_MARKER],
    ["id-card.php.jpg", PNG],
    ["id-card.png", PNG],
  ];
  const results = {};
  for (const [name, buf] of cases) {
    results[name] = await check(name, buf);
    console.log(name, results[name].accepted ? "ACCEPTED" : "REJECTED", results[name].reason || (results[name].detected && results[name].detected.mime));
  }
  const pass =
    !results["shell.jpg"].accepted &&
    !results["cert.png"].accepted &&
    !results["photo.php.jpg"].accepted &&
    !results["id-card.php.jpg"].accepted &&
    results["id-card.png"].accepted;
  fs.writeFileSync(path.join(__dirname, "upload_node_retest_evidence.json"), JSON.stringify({ library: "file-type", results, pass }, null, 2));
  console.log(pass ? "PASS" : "FAIL");
  process.exit(pass ? 0 : 1);
})();
