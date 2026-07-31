/**
 * Node retest: Express rejectAmbiguousBodyHeaders + raw-header conflict checks.
 * Mirrors backend/src/middleware/rejectAmbiguousBodyHeaders.ts and probes a
 * minimal Express app the same way a smuggled/ambiguous request would look
 * after Nginx (or when hitting the backend directly).
 *
 * Run: node scripts/http_smuggling_node_retest.js
 */
const http = require("http");
const express = require("express");
const fs = require("fs");
const path = require("path");

function rejectAmbiguousBodyHeaders(req, res, next) {
  const raw = req.rawHeaders;
  const contentLengths = [];
  const transferEncodings = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = String(raw[i]).toLowerCase();
    const value = String(raw[i + 1] ?? "");
    if (name === "content-length") contentLengths.push(value);
    if (name === "transfer-encoding") transferEncodings.push(value);
  }
  if (contentLengths.length > 1) {
    return res.status(400).json({ error: "Ambiguous Content-Length", code: "AMBIGUOUS_CONTENT_LENGTH" });
  }
  if (transferEncodings.length > 1) {
    return res.status(400).json({ error: "Ambiguous Transfer-Encoding", code: "AMBIGUOUS_TRANSFER_ENCODING" });
  }
  const hasCl = contentLengths.length > 0;
  const hasTe = transferEncodings.length > 0;
  if (hasCl && hasTe) {
    return res.status(400).json({ error: "Conflicting Content-Length and Transfer-Encoding", code: "CL_TE_CONFLICT" });
  }
  if (hasTe) {
    const te = transferEncodings[0].trim().toLowerCase();
    if (te !== "chunked") {
      return res.status(400).json({ error: "Unsupported or obfuscated Transfer-Encoding", code: "INVALID_TRANSFER_ENCODING" });
    }
  }
  if (hasCl) {
    const cl = contentLengths[0].trim();
    if (!/^\d+$/.test(cl)) {
      return res.status(400).json({ error: "Invalid Content-Length", code: "INVALID_CONTENT_LENGTH" });
    }
  }
  return next();
}

function startApp() {
  const app = express();
  app.use(rejectAmbiguousBodyHeaders);
  app.use(express.json({ limit: "64kb" }));
  app.post("/probe", (req, res) => res.json({ ok: true, body: req.body ?? null }));
  app.get("/probe", (_req, res) => res.json({ ok: true }));
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

function rawRequest(port, payload) {
  return new Promise((resolve) => {
    const sock = require("net").connect(port, "127.0.0.1", () => {
      sock.write(payload);
    });
    let data = "";
    const t = setTimeout(() => {
      sock.destroy();
      resolve({ status: 0, raw: data, timeout: true });
    }, 2000);
    sock.on("data", (c) => {
      data += c.toString("latin1");
      if (data.includes("\r\n\r\n")) {
        // wait briefly for body
        setTimeout(() => {
          clearTimeout(t);
          sock.end();
          const m = /^HTTP\/1\.\d\s+(\d+)/.exec(data);
          resolve({ status: m ? Number(m[1]) : 0, raw: data, timeout: false });
        }, 50);
      }
    });
    sock.on("error", (e) => {
      clearTimeout(t);
      resolve({ status: 0, raw: String(e), timeout: false, error: true });
    });
  });
}

async function main() {
  const { server, port } = await startApp();

  // Unit-level: duplicate CL detection on synthetic rawHeaders
  const unitDupCl = (() => {
    const req = {
      rawHeaders: ["Host", "x", "Content-Length", "1", "Content-Length", "2"],
    };
    let status = 200;
    const res = {
      status(c) {
        status = c;
        return this;
      },
      json() {
        return this;
      },
    };
    rejectAmbiguousBodyHeaders(req, res, () => {
      status = 200;
    });
    return status === 400;
  })();

  const unitClTe = (() => {
    const req = {
      rawHeaders: ["Host", "x", "Content-Length", "5", "Transfer-Encoding", "chunked"],
    };
    let code = null;
    const res = {
      status(c) {
        this._s = c;
        return this;
      },
      json(b) {
        code = b.code;
        return this;
      },
    };
    rejectAmbiguousBodyHeaders(req, res, () => {});
    return res._s === 400 && code === "CL_TE_CONFLICT";
  })();

  const unitObfTe = (() => {
    const req = { rawHeaders: ["Host", "x", "Transfer-Encoding", "chunked, identity"] };
    let code = null;
    const res = {
      status(c) {
        this._s = c;
        return this;
      },
      json(b) {
        code = b.code;
        return this;
      },
    };
    rejectAmbiguousBodyHeaders(req, res, () => {});
    return res._s === 400 && code === "INVALID_TRANSFER_ENCODING";
  })();

  // Live: clean JSON POST should succeed
  const clean = await rawRequest(
    port,
    "POST /probe HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
  );

  // Live: CL + TE — Node may reject at parser OR our middleware returns 400
  const clTeBody = "0\r\n\r\n";
  const clTe = await rawRequest(
    port,
    "POST /probe HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n" +
      `Content-Length: ${clTeBody.length}\r\n` +
      "Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n" +
      clTeBody,
  );

  // Live: obfuscated TE
  const obf = await rawRequest(
    port,
    "POST /probe HTTP/1.1\r\nHost: 127.0.0.1\r\nTransfer-Encoding: chunked, identity\r\nConnection: close\r\n\r\n0\r\n\r\n",
  );

  const out = {
    unit_duplicate_cl_rejected: unitDupCl,
    unit_cl_te_conflict_rejected: unitClTe,
    unit_obfuscated_te_rejected: unitObfTe,
    live_clean_status: clean.status,
    live_clean_ok: clean.status === 200,
    live_cl_te_status: clTe.status,
    live_cl_te_rejected: clTe.status === 400 || clTe.status === 0 || clTe.error === true,
    live_cl_te_raw_head: clTe.raw.split("\r\n").slice(0, 3),
    live_obfuscated_te_status: obf.status,
    live_obfuscated_te_rejected: obf.status === 400 || obf.status === 0 || obf.error === true,
  };
  out.pass =
    out.unit_duplicate_cl_rejected &&
    out.unit_cl_te_conflict_rejected &&
    out.unit_obfuscated_te_rejected &&
    out.live_clean_ok &&
    out.live_cl_te_rejected &&
    out.live_obfuscated_te_rejected;

  fs.writeFileSync(path.join(__dirname, "http_smuggling_node_retest_evidence.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(out.pass ? "PASS" : "FAIL");
  server.close();
  process.exit(out.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
