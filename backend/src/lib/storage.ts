import fs from "fs";
import fs_promises from "fs/promises";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { JWT_ALGORITHMS } from "./jwt";

const SIGN_OPTIONS: jwt.SignOptions = { algorithm: JWT_ALGORITHMS[0] };
const VERIFY_OPTIONS: jwt.VerifyOptions = { algorithms: [...JWT_ALGORITHMS] };

/**
 * Local-disk "private bucket": UUID object keys under UPLOAD_DIR, never the
 * client filename, never mounted via express.static. Reads only happen after
 * a short-lived signed download token is verified (documents + task files).
 */

fs.mkdirSync(env.uploadDir, { recursive: true });

/** Random object key — no extension, no original name. */
export function buildStorageKey(): string {
  return uuidv4();
}

export async function saveFile(storageKey: string, buffer: Buffer): Promise<void> {
  // Reject path traversal even if a caller mishandles the key.
  if (storageKey.includes("..") || storageKey.includes("/") || storageKey.includes("\\")) {
    throw new Error("Invalid storage key");
  }
  const filePath = path.join(env.uploadDir, storageKey);
  await fs_promises.writeFile(filePath, buffer);
}

export async function readFile(storageKey: string): Promise<Buffer> {
  if (storageKey.includes("..") || storageKey.includes("/") || storageKey.includes("\\")) {
    throw new Error("Invalid storage key");
  }
  const filePath = path.join(env.uploadDir, storageKey);
  return fs_promises.readFile(filePath);
}

export type DownloadResourceType = "document" | "task_submission";

export interface DownloadTokenPayload {
  storageKey: string;
  purpose: "file_download";
  resourceType: DownloadResourceType;
  resourceId: string;
  mimeType: string;
  downloadName: string;
}

export function signDownloadToken(input: {
  storageKey: string;
  resourceType: DownloadResourceType;
  resourceId: string;
  mimeType: string;
  downloadName: string;
}): { token: string; expiresInSeconds: number } {
  const expiresInSeconds = env.signedUrlTtlMin * 60;
  const token = jwt.sign(
    {
      storageKey: input.storageKey,
      purpose: "file_download",
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      mimeType: input.mimeType,
      downloadName: input.downloadName,
    } satisfies DownloadTokenPayload,
    env.jwtAccessSecret,
    { ...SIGN_OPTIONS, expiresIn: expiresInSeconds },
  );
  return { token, expiresInSeconds };
}

export function verifyDownloadToken(token: string): DownloadTokenPayload {
  const payload = jwt.verify(token, env.jwtAccessSecret, VERIFY_OPTIONS) as DownloadTokenPayload;
  if (payload.purpose !== "file_download") {
    throw new Error("Invalid download token");
  }
  if (!payload.storageKey || !payload.resourceType || !payload.resourceId) {
    throw new Error("Invalid download token payload");
  }
  return payload;
}
