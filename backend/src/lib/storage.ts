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
 * Local-disk implementation of the "Upload Service" described in the
 * architecture doc (S3/Cloudinary in production, local + Multer for dev).
 * Files are written under a random UUID key — never the original filename —
 * inside a private, non-web-served directory. Access is only ever through
 * signOneTimeUrl()/verifyDownloadToken(), matching the "no public bucket"
 * requirement.
 */

fs.mkdirSync(env.uploadDir, { recursive: true });

export function buildStorageKey(): string {
  return uuidv4();
}

export async function saveFile(storageKey: string, buffer: Buffer): Promise<void> {
  const filePath = path.join(env.uploadDir, storageKey);
  await fs_promises.writeFile(filePath, buffer);
}

export async function readFile(storageKey: string): Promise<Buffer> {
  const filePath = path.join(env.uploadDir, storageKey);
  return fs_promises.readFile(filePath);
}

interface DownloadTokenPayload {
  storageKey: string;
  documentId: string;
  purpose: "file_download";
}

/** Short-lived signed URL token (5-10 min), generated per request after an authorization check. */
export function signDownloadToken(documentId: string, storageKey: string): { token: string; expiresInSeconds: number } {
  const expiresInSeconds = env.signedUrlTtlMin * 60;
  const token = jwt.sign(
    { documentId, storageKey, purpose: "file_download" } satisfies DownloadTokenPayload,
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
  return payload;
}
