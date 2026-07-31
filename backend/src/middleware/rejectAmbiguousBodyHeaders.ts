import { Request, Response, NextFunction } from "express";

/**
 * Defense-in-depth against HTTP request smuggling / desync:
 * reject ambiguous or conflicting body-framing headers that Nginx should
 * already have dropped. Inspects rawHeaders so duplicate Content-Length /
 * Transfer-Encoding lines are visible even when Node folds values.
 *
 * Place this middleware as early as possible (before body parsers).
 */
export function rejectAmbiguousBodyHeaders(req: Request, res: Response, next: NextFunction) {
  const raw = req.rawHeaders;
  const contentLengths: string[] = [];
  const transferEncodings: string[] = [];

  for (let i = 0; i < raw.length; i += 2) {
    const name = String(raw[i]).toLowerCase();
    const value = String(raw[i + 1] ?? "");
    if (name === "content-length") contentLengths.push(value);
    if (name === "transfer-encoding") transferEncodings.push(value);
  }

  if (contentLengths.length > 1) {
    return res.status(400).json({
      error: "Ambiguous Content-Length",
      code: "AMBIGUOUS_CONTENT_LENGTH",
    });
  }

  if (transferEncodings.length > 1) {
    return res.status(400).json({
      error: "Ambiguous Transfer-Encoding",
      code: "AMBIGUOUS_TRANSFER_ENCODING",
    });
  }

  const hasCl = contentLengths.length > 0;
  const hasTe = transferEncodings.length > 0;

  if (hasCl && hasTe) {
    return res.status(400).json({
      error: "Conflicting Content-Length and Transfer-Encoding",
      code: "CL_TE_CONFLICT",
    });
  }

  if (hasTe) {
    // Only a single, exact "chunked" token is allowed (case-insensitive).
    // Obfuscations used in smuggling (e.g. "chunked, identity", "xchunked",
    // "chunked\r\nTransfer-Encoding: chunked") are rejected.
    const te = transferEncodings[0].trim().toLowerCase();
    if (te !== "chunked") {
      return res.status(400).json({
        error: "Unsupported or obfuscated Transfer-Encoding",
        code: "INVALID_TRANSFER_ENCODING",
      });
    }
  }

  if (hasCl) {
    const cl = contentLengths[0].trim();
    // Reject non-decimal / negative / multi-value folded CL ("3, 3").
    if (!/^\d+$/.test(cl)) {
      return res.status(400).json({
        error: "Invalid Content-Length",
        code: "INVALID_CONTENT_LENGTH",
      });
    }
  }

  return next();
}
