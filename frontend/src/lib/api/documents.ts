import { apiFetch, apiUrl } from "./client";
import type { AppDocument, DocType } from "./types";

export interface UploadDocumentResult {
  id: string;
  storageKey: string;
  docType: DocType;
  isVerified: boolean;
}

export interface ListDocumentsParams {
  employeeId?: string;
  docType?: DocType;
  isVerified?: boolean;
}

export function listDocuments(params: ListDocumentsParams = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && qs.set(k, String(v)));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<AppDocument[]>(`/api/documents${suffix}`);
}

export function uploadDocument(file: File, docType: DocType, employeeId?: string) {
  const form = new FormData();
  form.set("file", file);
  form.set("docType", docType);
  if (employeeId) form.set("employeeId", employeeId);
  return apiFetch<UploadDocumentResult>("/api/documents/upload", { method: "POST", body: form });
}

export async function getSignedUrl(documentId: string) {
  return apiFetch<{ url: string; expiresInSeconds: number }>(`/api/documents/${documentId}/signed-url`);
}

/** Resolves a signed download token to a fetchable absolute URL. */
export function resolveFileUrl(relativeUrl: string) {
  return apiUrl(relativeUrl);
}

export function verifyDocument(id: string) {
  return apiFetch<{ id: string; isVerified: boolean }>(`/api/documents/${id}/verify`, { method: "PATCH" });
}

/** Opens a document in a new tab by first minting a signed URL, then navigating to it. */
export async function openDocument(documentId: string) {
  const { url } = await getSignedUrl(documentId);
  window.open(resolveFileUrl(url), "_blank", "noopener,noreferrer");
}
