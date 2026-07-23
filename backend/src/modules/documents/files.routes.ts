import { Router } from "express";
import { asyncHandler, HttpError } from "../../middleware/errorHandler";
import { fileDownloadRateLimitByIp } from "../../middleware/rateLimit";
import { prisma } from "../../lib/prisma";
import { verifyDownloadToken, readFile } from "../../lib/storage";

const router = Router();

/**
 * The actual file bytes, gated purely by the short-lived signed token
 * minted in documents.controller#getSignedUrl. No session/cookie is
 * required here — the token itself IS the authorization, exactly like a
 * pre-signed S3 URL.
 */
router.get(
  "/:token",
  fileDownloadRateLimitByIp,
  asyncHandler(async (req, res) => {
    let payload;
    try {
      payload = verifyDownloadToken(req.params.token);
    } catch {
      throw new HttpError(401, "Download link expired or invalid");
    }

    const document = await prisma.document.findUnique({ where: { id: payload.documentId } });
    if (!document || document.storageKey !== payload.storageKey) {
      throw new HttpError(404, "Document not found");
    }

    const buffer = await readFile(document.storageKey);
    res.setHeader("Content-Type", document.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.originalName)}"`);
    res.setHeader("Cache-Control", "no-store");
    return res.send(buffer);
  })
);

export default router;
