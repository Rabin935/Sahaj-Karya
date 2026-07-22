import crypto from "crypto";
import { env } from "../config/env";

/**
 * Field-level encryption for sensitive columns (national_id, bank_account_no,
 * base_salary, mfa_secret, disciplinary_cases.description).
 * AES-256-GCM: random 12-byte IV per value, auth tag appended, all base64-encoded
 * as `iv:tag:ciphertext` so it fits in a VARCHAR/TEXT column.
 */

const ALGO = "aes-256-gcm";
const key = Buffer.from(env.fieldEncryptionKey, "base64");

if (key.length !== 32) {
  throw new Error("FIELD_ENCRYPTION_KEY must decode to exactly 32 bytes (base64-encoded AES-256 key)");
}

export function encryptField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptField(stored: string): string {
  const [ivB64, tagB64, dataB64] = stored.split(":");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Malformed encrypted field value");
  }
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
  return plaintext.toString("utf8");
}

/** Masks a decrypted secret for responses where only a hint should be shown (e.g. bank account). */
export function maskSecret(value: string, visibleTail = 4): string {
  if (value.length <= visibleTail) return "*".repeat(value.length);
  return "*".repeat(value.length - visibleTail) + value.slice(-visibleTail);
}
