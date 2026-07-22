import FileType from "file-type";
import { HttpError } from "../middleware/errorHandler";

/** Allowlist, not a blocklist — anything not recognized as one of these is rejected outright. */
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]);

export async function assertSafeUpload(buffer: Buffer): Promise<{ mime: string; ext: string }> {
  const detected = await FileType.fromBuffer(buffer);

  if (!detected || !ALLOWED_MIME_TYPES.has(detected.mime)) {
    throw new HttpError(415, "Unsupported or unrecognized file type. Only PDF and image files are accepted.");
  }

  return { mime: detected.mime, ext: detected.ext };
}
