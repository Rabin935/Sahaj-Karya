import { apiFetch, apiUrl } from "./client";
import type { Task, TaskPriority, SubmissionReviewStatus } from "./types";

export function createTask(input: { title: string; description?: string; assignedTo: string; priority: TaskPriority; deadline?: string }) {
  return apiFetch<Task>("/api/tasks", { method: "POST", body: JSON.stringify(input) });
}

export function getMyTasks() {
  return apiFetch<Task[]>("/api/tasks/me");
}

export function getSectorTasks() {
  return apiFetch<Task[]>("/api/tasks/sector");
}

export function submitTask(taskId: string, notes: string, file?: File | null) {
  const form = new FormData();
  if (notes) form.set("notes", notes);
  if (file) form.set("file", file);
  return apiFetch(`/api/tasks/${taskId}/submissions`, { method: "POST", body: form });
}

export function reviewSubmission(taskId: string, subId: string, input: { reviewStatus: SubmissionReviewStatus; reviewComment?: string }) {
  return apiFetch(`/api/tasks/${taskId}/submissions/${subId}/review`, { method: "PATCH", body: JSON.stringify(input) });
}

/** Mint a short-lived signed URL (after auth), then open /api/files/:token — never a direct disk path. */
export async function openSubmissionFile(taskId: string, subId: string) {
  const { url } = await apiFetch<{ url: string; expiresInSeconds: number }>(`/api/tasks/${taskId}/submissions/${subId}/file`);
  window.open(apiUrl(url), "_blank", "noopener,noreferrer");
}
