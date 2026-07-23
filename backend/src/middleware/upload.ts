import multer from "multer";
import { env } from "../config/env";

/**
 * multer buffers the upload in memory so we can magic-byte sniff it and
 * enforce the extension allow-list (lib/fileValidation.ts) before anything
 * touches disk. Client-supplied Content-Type / filename are never trusted alone.
 * Size is capped via MAX_UPLOAD_MB (default 10).
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
});
