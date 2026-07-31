import { Router } from "express";
import { asyncHandler, HttpError } from "../../middleware/errorHandler";
import { fileDownloadRateLimitByIp } from "../../middleware/rateLimit";
import { prisma } from "../../lib/prisma";
import { verifyDownloadToken, readFile } from "../../lib/storage";

const router = Router();

/**
 * File bytes gated by a short-lived signed token minted only after an
 * authorization check (documents.controller#getSignedUrl or
 * tasks.controller#getSubmissionFile). No session cookie required — the
 * token is the capability, like a pre-signed S3 URL. Upload directory is
 * never exposed via express.static.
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

    if (payload.resourceType === "document") {
      const document = await prisma.document.findUnique({ where: { id: payload.resourceId } });
      if (!document || document.storageKey !== payload.storageKey) {
        throw new HttpError(404, "Document not found");
      }
    } else if (payload.resourceType === "task_submission") {
      const submission = await prisma.taskSubmission.findUnique({ where: { id: payload.resourceId } });
      if (!submission || submission.fileStorageKey !== payload.storageKey) {
        throw new HttpError(404, "Submission file not found");
      }
    } else {
      throw new HttpError(401, "Download link expired or invalid");
    }

    const buffer = await readFile(payload.storageKey);
    const safeName = payload.downloadName.replace(/["\r\n]/g, "_");
    res.setHeader("Content-Type", payload.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(safeName)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    return res.send(buffer);
  })
);

export default router;
