import path from "path";
import FileType from "file-type";
import { HttpError } from "../middleware/errorHandler";

/**
 * Allow-list (not blocklist). Client Content-Type and filename are never
 * authoritative — magic bytes decide the real type, then the client-facing
 * extension must also be on this allow-list (blocks shell.php.jpg tricks).
 */
const ALLOWED_BY_MIME: Record<string, readonly string[]> = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "application/pdf": ["pdf"],
};

const ALLOWED_MIME_TYPES = new Set(Object.keys(ALLOWED_BY_MIME));
const ALLOWED_EXTENSIONS = new Set(Object.values(ALLOWED_BY_MIME).flat());

/** Extensions that must never appear anywhere in the client filename. */
const DANGEROUS_EXTENSIONS = new Set([
  "php",
  "phtml",
  "php3",
  "php4",
  "php5",
  "phar",
  "asp",
  "aspx",
  "jsp",
  "jspx",
  "cgi",
  "pl",
  "py",
  "rb",
  "sh",
  "bash",
  "exe",
  "dll",
  "bat",
  "cmd",
  "ps1",
  "vbs",
  "js",
  "mjs",
  "cjs",
  "html",
  "htm",
  "shtml",
  "svg", // SVG can carry script; not in image allow-list either
  "xml",
  "svgz",
]);

export interface SafeUploadResult {
  mime: string;
  /** Canonical extension derived from magic bytes (not the client name). */
  ext: string;
  /** Sanitized display name ending in the sniffed extension. */
  safeOriginalName: string;
}

function clientExtensions(originalName: string): string[] {
  const base = path.basename(originalName || "").toLowerCase();
  const parts = base.split(".").slice(1);
  return parts.filter(Boolean);
}

function assertClientFilenameSafe(originalName: string, sniffedExt: string): void {
  const exts = clientExtensions(originalName);
  if (exts.length === 0) {
    throw new HttpError(415, "Upload filename must include an allowed extension (pdf, png, jpg, jpeg, webp, gif).");
  }

  for (const ext of exts) {
    if (DANGEROUS_EXTENSIONS.has(ext)) {
      throw new HttpError(415, `Forbidden extension ".${ext}" in filename. Only PDF and image files are accepted.`);
    }
  }

  const last = exts[exts.length - 1];
  if (!ALLOWED_EXTENSIONS.has(last)) {
    throw new HttpError(415, `Extension ".${last}" is not allowed. Only PDF and image files are accepted.`);
  }

  // Final extension must match what magic bytes say (blocks .php renamed to .jpg
  // when sniffing already failed, and blocks mismatched labels like photo.png for a JPEG).
  const allowedForSniff = ALLOWED_BY_MIME[
    Object.entries(ALLOWED_BY_MIME).find(([, list]) => list.includes(sniffedExt))?.[0] ?? ""
  ];
  if (!allowedForSniff || !allowedForSniff.includes(last)) {
    // Allow jpeg/jpg interchange when sniffed as jpg/jpeg
    const jpegFamily = sniffedExt === "jpg" || sniffedExt === "jpeg";
    if (!(jpegFamily && (last === "jpg" || last === "jpeg"))) {
      throw new HttpError(
        415,
        `Filename extension ".${last}" does not match detected file type ".${sniffedExt}".`,
      );
    }
  }
}

/** Neutralize path separators / control chars; force sniffed extension. */
export function sanitizeOriginalName(originalName: string, sniffedExt: string): string {
  const rawBase = path.basename(originalName || "upload").replace(/[/\\]/g, "_");
  const withoutExt = rawBase.replace(/\.[^.]+$/g, "");
  const cleaned = withoutExt.replace(/[^\w.\- ()[\]]+/g, "_").replace(/^\.+/, "").slice(0, 160) || "upload";
  return `${cleaned}.${sniffedExt}`;
}

/**
 * Magic-byte sniff + extension allow-list. Never trusts client MIME or path.
 */
export async function assertSafeUpload(buffer: Buffer, originalName = "upload"): Promise<SafeUploadResult> {
  if (!buffer || buffer.length === 0) {
    throw new HttpError(400, "Empty file upload");
  }

  const detected = await FileType.fromBuffer(buffer);

  if (!detected || !ALLOWED_MIME_TYPES.has(detected.mime)) {
    throw new HttpError(415, "Unsupported or unrecognized file type. Only PDF and image files are accepted.");
  }

  const allowedExts = ALLOWED_BY_MIME[detected.mime];
  if (!allowedExts.includes(detected.ext)) {
    throw new HttpError(415, "Unsupported or unrecognized file type. Only PDF and image files are accepted.");
  }

  assertClientFilenameSafe(originalName, detected.ext);

  return {
    mime: detected.mime,
    ext: detected.ext,
    safeOriginalName: sanitizeOriginalName(originalName, detected.ext),
  };
}

/** Re-sniff bytes already on disk (no client filename). Used when minting download tokens. */
export async function sniffStoredUpload(buffer: Buffer): Promise<SafeUploadResult> {
  if (!buffer || buffer.length === 0) {
    throw new HttpError(404, "File not found");
  }
  const detected = await FileType.fromBuffer(buffer);
  if (!detected || !ALLOWED_MIME_TYPES.has(detected.mime)) {
    throw new HttpError(415, "Stored file failed content-type validation");
  }
  return {
    mime: detected.mime,
    ext: detected.ext,
    safeOriginalName: `download.${detected.ext}`,
  };
}

export const UPLOAD_ALLOWED_MIME_TYPES = ALLOWED_MIME_TYPES;
export const UPLOAD_ALLOWED_EXTENSIONS = ALLOWED_EXTENSIONS;
