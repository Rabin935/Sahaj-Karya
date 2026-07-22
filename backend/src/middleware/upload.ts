import multer from "multer";
import { env } from "../config/env";

/**
 * multer buffers the upload in memory so we can magic-byte sniff it
 * (see lib/fileValidation.ts) before anything touches disk. Extension /
 * client-supplied Content-Type are never trusted on their own.
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
});
